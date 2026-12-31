export const PRODUCTS = [
  {
    id: "monsoon-malabar",
    name: "Monsoon Malabar",
    meta: "Whole bean · 250 g",
    notes: "Dark cocoa · toasted almond · low acidity",
    priceMinor: 200,
    art: "/assets/bag-malabar.svg",
    tag: "Best seller",
  },
  {
    id: "studio-mug",
    name: "Studio Ceramic Mug",
    meta: "Hand-glazed stoneware · 300 ml",
    notes: "Midnight speckle · dishwasher safe",
    priceMinor: 200,
    art: "/assets/mug.svg",
    tag: "New",
  },
  {
    id: "coorg-filter",
    name: "Coorg Filter Roast",
    meta: "Fine grind · 250 g",
    notes: "Jaggery · cardamom · bright finish",
    priceMinor: 300,
    art: "/assets/bag-coorg.svg",
    tag: "Small batch",
  },
];

export function findProduct(id) {
  return PRODUCTS.find((p) => p.id === id) ?? null;
}

export function priceCart(items) {
  let subtotalMinor = 0;
  const lines = [];
  for (const item of Array.isArray(items) ? items : []) {
    const product = findProduct(item?.id);
    const qty = Number.isInteger(item?.qty) && item.qty > 0 && item.qty <= 10 ? item.qty : 0;
    if (!product || !qty) continue;
    subtotalMinor += product.priceMinor * qty;
    lines.push({ ...product, qty });
  }
  return { lines, subtotalMinor };
}
