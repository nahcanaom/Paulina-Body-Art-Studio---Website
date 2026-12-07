'use strict';

/**
 * Imports every photo in public/assets/catalogue-images into the studio
 * catalogue (the Supabase `jewelry_catalogue` table the public catalogue page
 * and the admin dashboard both read).
 *
 * The folder layout is the metadata:
 *   public/assets/catalogue-images/<Collection>/<Design>/<Design>(n).png
 *   public/assets/catalogue-images/<Collection>/<Product> (<sizes>).png
 *
 * - A design folder is one product; its files are the product views.
 * - A flat file is one product; sizes are read from the parenthesised list in
 *   the file name when present.
 * - Prices are not encoded in the file names, so every imported item starts at
 *   the catalogue's default price and can be edited in the admin dashboard.
 *
 * Safe to re-run: ids are derived from the relative path, existing rows are
 * reported and never overwritten. Run with --execute to write to Supabase.
 */

require('dotenv').config({ quiet: true });

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');

const ROOT = path.join(__dirname, '..', 'public', 'assets', 'catalogue-images');
const TABLE = 'jewelry_catalogue';
const DEFAULT_PRICE = 600;
// Used only when a photo's file name carries no size at all.
const DEFAULT_SIZES = {
  'Basic Jewelry ASTM F136 Titanium': ['3mm', '4mm'],
  'Upgraded Flatback Labret': ['2mm', '3mm', '4mm'],
  'Navel Jewelry basic - upgraded': ['10mm 14g'],
  Aftercare: ['75.2ml'],
  'Piercing Tools ASTM F136 Titanium': ['16g']
};

// One product per file (flat folders) or per sub-folder (collection folders).
const COLLECTIONS = {
  'Basic Jewelry ASTM F136 Titanium': {
    category: 'Ear',
    subcategory: 'Helix',
    material: 'ASTM F136 Titanium'
  },
  'Upgraded Flatback Labret': {
    category: 'Ear',
    subcategory: 'Flat',
    material: 'ASTM F136 Titanium',
    grouped: true
  },
  'Navel Jewelry basic - upgraded': {
    category: 'Navel',
    subcategory: 'Navel',
    material: 'ASTM F136 Titanium',
    grouped: true
  },
  Aftercare: {
    category: 'Aftercare',
    subcategory: 'Saline Spray',
    material: 'Saline Solution'
  },
  'Piercing Tools ASTM F136 Titanium': {
    category: 'Tools',
    subcategory: 'Piercing Tools',
    material: 'ASTM F136 Titanium'
  }
};

const naturalCompare = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

function assetUrl(relativePath) {
  return `/${relativePath.split(path.sep).map(encodeURIComponent).join('/')}`;
}

function slugFor(relativePath) {
  return relativePath
    .replace(/\.(png|jpe?g|webp)$/i, '')
    .replace(/(\d+)\s*$/,'$1')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

/**
 * Deterministic numeric id (the table's id column is a bigint) in a range the
 * studio's own rows do not use, so re-running the script never duplicates a
 * product.
 */
function itemId(relativePath) {
  const digest = crypto.createHash('sha256').update(`paulina:catalogue-asset:${relativePath}`).digest('hex');
  return 9100000000 + (parseInt(digest.slice(0, 10), 16) % 1000000000);
}

/**
 * Splits a size list into individual sizes while keeping a gauge/length pair
 * such as "16g 6mm" together. "3mm  4mm" → ["3mm", "4mm"].
 */
function splitSizes(list) {
  const sizes = [];
  list
    .split(/[,;&/]+/)
    .map((token) => token.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .forEach((token) => {
      if (/^\d+(?:\.\d+)?g \d+(?:\.\d+)?mm$/i.test(token)) {
        sizes.push(token);
        return;
      }
      token.split(/\s+(?=\d)/).forEach((value) => {
        if (value.trim()) sizes.push(value.trim());
      });
    });
  return sizes;
}

/** "Fleur 3mm" → { name: "Fleur", sizes: ["3mm"] } */
function parseProductText(text) {
  const fileSizes = [];
  const name = String(text)
    .replace(/\.(png|jpe?g|webp)$/i, '')
    .replace(/\s*\(\s*\d+\s*\)\s*$/, '') // "Annie(2)" view index
    .replace(/\(([^)]*)\)/g, (_, list) => {
      fileSizes.push(...splitSizes(list));
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();

  const sizePattern = /((?:\d+(?:\.\d+)?\s*(?:mm|g|ml)(?:\s*(?:&|,|\/)\s*)?)+)/gi;
  const inlineSizes = [];
  const withoutSizes = name
    .replace(sizePattern, (match) => {
      inlineSizes.push(...splitSizes(match));
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();

  const sizes = [...new Set([...fileSizes, ...inlineSizes].map((size) => size.replace(/\s+/g, ' ')))];
  return { name: withoutSizes || name, sizes };
}

function readCollection(name) {
  const config = COLLECTIONS[name];
  if (!config) return [];

  const folder = path.join(ROOT, name);
  if (!fs.existsSync(folder)) return [];

  const entries = fs.readdirSync(folder, { withFileTypes: true });
  const products = [];

  if (config.grouped) {
    entries
      .filter((entry) => entry.isDirectory())
      .forEach((entry) => {
        const files = fs
          .readdirSync(path.join(folder, entry.name))
          .filter((file) => /\.(png|jpe?g|webp)$/i.test(file))
          .sort(naturalCompare);
        if (!files.length) return;

        const parsedFiles = files.map((file) => parseProductText(file));
        const sizes = [...new Set(parsedFiles.flatMap((parsed) => parsed.sizes))];
        products.push({
          collection: name,
          config,
          name: entry.name,
          sizes,
          images: files.map((file) => assetUrl(path.join('assets', 'catalogue-images', name, entry.name, file))),
          source: path.join(name, entry.name)
        });
      });
    return products;
  }

  entries
    .filter((entry) => entry.isFile() && /\.(png|jpe?g|webp)$/i.test(entry.name))
    .sort((a, b) => naturalCompare(a.name, b.name))
    .forEach((entry) => {
      const { name: productName, sizes } = parseProductText(entry.name);
      products.push({
        collection: name,
        config,
        name: productName,
        sizes,
        images: [assetUrl(path.join('assets', 'catalogue-images', name, entry.name))],
        source: path.join(name, entry.name)
      });
    });

  return products;
}

function buildPlan() {
  return Object.keys(COLLECTIONS)
    .flatMap(readCollection)
    .map((product, index) => ({
      ...product,
      id: itemId(product.source),
      reference: `asset-${slugFor(product.source)}`,
      displayOrder: index
    }))
    .map((product) => ({
      id: product.id,
      reference: product.reference,
      name: product.name,
      title: product.name,
      category: product.config.category,
      subcategory: product.config.subcategory,
      material: product.config.material,
      price: Number(product.config.price ?? DEFAULT_PRICE),
      sizes: product.sizes.length ? product.sizes : (DEFAULT_SIZES[product.collection] || []),
      active_size: (product.sizes.length ? product.sizes : (DEFAULT_SIZES[product.collection] || []))[0],
      social_media: 'Instagram',
      social_order_url: 'https://www.instagram.com/paulinabodyart/',
      image_url: product.images[0],
      thumbnail_url: product.images[0],
      images: product.images,
      is_active: true,
      is_published: true,
      display_order: product.displayOrder,
      viewCount: product.images.length
    }));
}

async function main() {
  const plan = buildPlan();
  if (!plan.length) {
    console.error('No catalogue images found in public/assets/catalogue-images.');
    process.exit(1);
  }

  const missing = plan.filter((item) => !fs.existsSync(path.join(__dirname, '..', 'public', decodeURIComponent(item.image_url))));
  if (missing.length) {
    console.error(`Missing files for ${missing.length} item(s):`, missing.slice(0, 5).map((item) => item.image_url));
    process.exit(1);
  }

  const summary = plan.map((item) => `${item.category} · ${item.subcategory} — ${item.name} (${item.viewCount} view${item.viewCount === 1 ? '' : 's'}, ${item.sizes.join(', ')})`);
  console.log(`${plan.length} catalogue products from ${fs.readdirSync(ROOT).length} folders:`);
  summary.forEach((line) => console.log(`  ${line}`));

  if (!process.argv.includes('--execute')) {
    console.log('\nDry run. Re-run with --execute to write these rows to Supabase.');
    return;
  }

  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) {
    console.error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (see .env).');
    process.exit(1);
  }

  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: existing, error: readError } = await supabase.from(TABLE).select('id,name,reference');
  if (readError) {
    console.error(`Could not read ${TABLE}: ${readError.message}`);
    process.exit(1);
  }

  const existingIds = new Set((existing || []).map((row) => String(row.id)));
  const existingReferences = new Set((existing || []).map((row) => String(row.reference || '')).filter(Boolean));
  const pending = plan.filter((item) => !existingIds.has(item.id) && !existingReferences.has(item.reference));

  if (!pending.length) {
    console.log(`\nAll ${plan.length} products are already in ${TABLE}; nothing to insert.`);
    return;
  }

  const now = new Date().toISOString();
  const rows = pending.map(({ viewCount, ...row }) => ({ ...row, created_at: now, updated_at: now }));

  for (let index = 0; index < rows.length; index += 25) {
    const batch = rows.slice(index, index + 25);
    const { error } = await supabase.from(TABLE).insert(batch);
    if (error) {
      console.error(`Insert failed after ${index} row(s): ${error.message}`);
      process.exit(1);
    }
    console.log(`Inserted ${Math.min(index + batch.length, rows.length)}/${rows.length}`);
  }

  const { count, error: countError } = await supabase
    .from(TABLE)
    .select('id', { count: 'exact', head: true })
    .eq('is_published', true);
  if (countError) {
    console.warn(`Inserted, but the verification count failed: ${countError.message}`);
  } else {
    console.log(`\nDone. ${pending.length} inserted; ${count} published catalogue rows now in ${TABLE}.`);
  }
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
