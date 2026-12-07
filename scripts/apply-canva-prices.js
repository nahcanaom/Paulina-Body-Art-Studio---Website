'use strict';

/**
 * Applies the prices from the studio's Canva price catalogue
 * (https://www.canva.com/design/DAHMaj478cE/pi3SmtybWE05FJH2_jmJAQ) to
 * jewelry_catalogue.
 *
 * Dry run by default. Pass --execute to write.
 */

const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
require(path.join(ROOT, 'node_modules/dotenv')).config({ path: path.join(ROOT, '.env'), quiet: true });
const { createClient } = require(path.join(ROOT, 'node_modules/@supabase/supabase-js'));

const EXECUTE = process.argv.includes('--execute');

/**
 * Upgraded Flatback Labret designs, priced per design on pages 3-35 of the
 * Canva catalogue. Every size (2mm/3mm/4mm) of a design shares its price.
 */
const UPGRADED_PRICES = {
  Stacy: 650,
  Storm: 550,
  Teo: 550,
  Juno: 550,
  Ray: 550,
  Bolt: 550,
  Bowie: 550,
  Blake: 550,
  Harper: 550,
  Sora: 550,
  Bia: 550,
  Jas: 850,
  Kendra: 850,
  Lei: 850,
  Lana: 850,
  Mishi: 850,
  Kirsten: 850,
  Rory: 850,
  Clover: 850,
  Cleo: 750,
  Zane: 750,
  Sofie: 750,
  Fleur: 750,
  Jae: 750,
  Taj: 750,
  Eula: 750,
  Felip: 750,
  Kai: 750,
  Inky: 750,
  Maia: 950,
  Ella: 750,
  Mari: 750,
  Anj: 1100,
  Lucille: 1100,
  Quinn: 1100,
  Rosie: 1100,
  Ari: 1100,
  Skyler: 1100,
  Ysa: 950,
  Emma: 950,
  Kelly: 1100,
  Via: 950,
  Ali: 950,
  Jean: 950,
  Mishka: 950,
  Miles: 950,
  Percy: 950,
  Nara: 950,
  Raven: 1500,
  Maise: 1500,
  Victoria: 1500,
  Molly: 1100,
  Vivienne: 1500,
  Marga: 950,
  Lottie: 950,
  Lily: 950,
  Ivy: 1000
};

/** Basic Jewelry (page 41-42) and Navel / Tools / Aftercare (pages 37-46). */
const OTHER_PRICES = [
  { category: 'Ear', name: 'Basic Bead', price: 100 },
  { category: 'Ear', name: 'Flatback Labret', price: 250 },
  { category: 'Ear', name: 'Spikes', price: 100 },
  { category: 'Ear', name: 'Circular Barbell', price: 500 },
  { category: 'Ear', name: 'Curved Barbell', price: 500 },
  { category: 'Ear', name: 'Barbell', price: 600 },
  { category: 'Navel', name: 'Basic', price: 600, sizes: ['10mm 14g'] },
  { category: 'Navel', name: 'Crystal', price: 850, sizes: ['10mm 14g'] },
  { category: 'Navel', name: 'Annie', price: 900, sizes: ['10mm 14g'] },
  { category: 'Tools', name: 'Internally Threaded Taper', price: 250 },
  {
    category: 'Aftercare',
    name: 'Neilmed Piercing Aftercare',
    price: 990,
    description: '75.2ml — ₱990 · 177ml — ₱1,290'
  }
];

async function main() {
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false }
  });

  const { data: rows, error } = await supabase
    .from('jewelry_catalogue')
    .select('id, name, category, reference, price, sizes, description, is_published');
  if (error) throw error;

  const real = rows.filter((row) => String(row.reference || '').startsWith('asset-'));
  const placeholders = rows.filter((row) => String(row.reference || '').startsWith('paulina-demo-catalogue-'));

  const updates = [];
  const upgraded = real.filter((row) => row.category === 'Ear' && row.sizes?.includes('2mm') && row.price !== undefined);
  for (const row of upgraded) {
    const price = UPGRADED_PRICES[row.name];
    if (price === undefined) {
      console.log('NO CANVA PRICE for upgraded design:', row.name);
      continue;
    }
    if (row.price !== price) updates.push({ id: row.id, name: row.name, patch: { price } });
  }

  for (const entry of OTHER_PRICES) {
    const candidates = real.filter((row) => row.category === entry.category && row.name === entry.name);
    if (candidates.length !== 1) {
      console.log(`EXPECTED ONE ${entry.category}/${entry.name}, found ${candidates.length}`);
      continue;
    }
    const row = candidates[0];
    const patch = { price: entry.price };
    if (entry.sizes) patch.sizes = entry.sizes;
    if (entry.description) patch.description = entry.description;
    const changed =
      row.price !== patch.price ||
      (patch.sizes && JSON.stringify(row.sizes) !== JSON.stringify(patch.sizes)) ||
      (patch.description && row.description !== patch.description);
    if (changed) updates.push({ id: row.id, name: row.name, patch });
  }

  console.log(`rows: ${rows.length} (${real.length} imported, ${placeholders.length} placeholders)`);
  console.log(`price updates: ${updates.length}`);

  if (!EXECUTE) {
    for (const item of updates) console.log(`  would set ${item.name} ->`, JSON.stringify(item.patch));
    console.log('\nDry run. Re-run with --execute to apply.');
    return;
  }

  for (const item of updates) {
    const { error: updateError } = await supabase.from('jewelry_catalogue').update(item.patch).eq('id', item.id);
    if (updateError) throw new Error(`${item.name}: ${updateError.message}`);
    console.log('updated', item.name, JSON.stringify(item.patch));
  }

  // The six paulina-demo-catalogue-* rows duplicate the real Basic Jewelry
  // products with demo artwork; hide them from the public catalogue.
  if (placeholders.length) {
    const ids = placeholders.map((row) => row.id);
    const { error: hideError } = await supabase.from('jewelry_catalogue').update({ is_published: false }).in('id', ids);
    if (hideError) throw hideError;
    console.log('unpublished placeholders:', placeholders.map((row) => row.name).join(', '));
  }

  console.log('done');
}

main().catch((error) => {
  console.error('failed:', error.message);
  process.exit(1);
});
