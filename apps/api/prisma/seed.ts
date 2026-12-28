/**
 * Seeds a demo catalog (categories, brands, products, SKUs, inventory) into an existing shop.
 *
 *   SEED_DATABASE   required; must equal the database name in DATABASE_URL, so the target is explicit
 *   SEED_SHOP_EMAIL optional; login email of the shop. Needed only when several shops exist
 *
 * Safe to re-run: existing rows are left untouched, so edits and sold stock are never reset.
 */
import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { AccountType, PrismaClient } from './generated/prisma';

const INVENTORY_LOCATION = 'Main warehouse';
const CATEGORIES = ['Workspace', 'Travel', 'Audio', 'Style'];

type SeedProduct = {
    name: string;
    intro: string;
    content: string;
    category: string;
    brand: string;
    /** Whole dollars: checkout totals are multiplied by 100 before they reach Stripe. */
    price: number;
    stock: number;
    photo: string;
    attributes: Record<string, string>;
};

const PRODUCTS: SeedProduct[] = [
    { name: 'Slim Wireless Keyboard', intro: 'Low-profile wireless keyboard with quiet keys and a full-size layout.', content: 'A slim aluminum keyboard for tidy desks. Pairs with up to three devices and recharges over USB-C.', category: 'Workspace', brand: 'Typeform Works', price: 89, stock: 40, photo: '1587829741301-dc798b83add3', attributes: { color: 'Silver', layout: 'US' } },
    { name: 'Architect Floor Lamp', intro: 'Adjustable metal floor lamp with a wide shade for focused reading light.', content: 'A tall steel lamp with a tilting head and a weighted base. Takes a standard E27 bulb.', category: 'Workspace', brand: 'Halden Light', price: 119, stock: 22, photo: '1507473885765-e6ed057f782c', attributes: { color: 'Graphite' } },
    { name: 'Everyday Ceramic Mug', intro: 'Glazed white ceramic mug with a comfortable handle, 350 ml.', content: 'A simple stoneware mug for coffee or tea. Dishwasher and microwave safe.', category: 'Workspace', brand: 'Clay and Co', price: 16, stock: 150, photo: '1514228742587-6b1558fcca3d', attributes: { color: 'White', capacity: '350 ml' } },
    { name: 'Interchangeable Lens Camera Set', intro: 'Digital camera body with three lenses for portraits, street, and landscape.', content: 'A starter set with one camera body, three lenses, a battery, and a charger.', category: 'Workspace', brand: 'Obscura', price: 749, stock: 12, photo: '1516035069371-29a1b244cc32', attributes: { color: 'Black' } },
    { name: 'Daily Laptop Backpack', intro: 'Navy 20L backpack with a padded sleeve for laptops up to 15 inches.', content: 'A structured backpack with a front pocket, a laptop sleeve, and side storage for a bottle.', category: 'Travel', brand: 'Wayfare', price: 98, stock: 35, photo: '1553062407-98eeb64c6a62', attributes: { color: 'Navy', volume: '20 L' } },
    { name: 'Matte Thermal Bottle', intro: 'Double-wall steel bottle with a matte green finish, 500 ml.', content: 'Keeps drinks hot or cold on the go. The screw cap seals fully, so it can travel inside a bag.', category: 'Travel', brand: 'Wayfare', price: 32, stock: 120, photo: '1602143407151-7111542de6e8', attributes: { color: 'Green', capacity: '500 ml' } },
    { name: 'Over-Ear Wireless Headphones', intro: 'Foldable over-ear headphones with soft cushions and wireless playback.', content: 'Comfortable headphones for commuting and calls. Folds flat and includes a cable for wired use.', category: 'Audio', brand: 'Tonal', price: 159, stock: 48, photo: '1505740420928-5e560c06d30e', attributes: { color: 'Black' } },
    { name: 'Portable Fabric Speaker', intro: 'Rugged cylinder speaker with a woven fabric cover for indoor and outdoor use.', content: 'A portable speaker that charges over USB-C and fits in a backpack side pocket.', category: 'Audio', brand: 'Tonal', price: 129, stock: 30, photo: '1608043152269-423dbba4e7e1', attributes: { color: 'Black' } },
    { name: 'Clean Dial Watch', intro: 'Minimal watch with a dark dial and a light silicone strap.', content: 'A lightweight watch with a plain dial. The strap is easy to swap without tools.', category: 'Style', brand: 'Plain Hour', price: 145, stock: 26, photo: '1523275335684-37898b6baf30', attributes: { color: 'Light grey' } },
    { name: 'Classic Black Sunglasses', intro: 'Square-frame sunglasses with dark lenses and a glossy black finish.', content: 'A classic acetate frame. Comes with a soft pouch and a cleaning cloth.', category: 'Style', brand: 'Plain Hour', price: 76, stock: 60, photo: '1572635196237-14b3f281503f', attributes: { color: 'Black' } },
    { name: 'Heavyweight Cotton Tee', intro: 'Plain white crew-neck t-shirt in heavyweight cotton.', content: 'A regular-fit tee that holds its shape after washing. Machine wash cold.', category: 'Style', brand: 'Loom Basics', price: 28, stock: 200, photo: '1521572163474-6864f9cf17ab', attributes: { color: 'White', size: 'M' } },
    { name: 'Lightweight Running Shoe', intro: 'Breathable red knit running shoe with a flexible cushioned sole.', content: 'A light shoe for daily runs and gym sessions, with a knit upper and a grippy outsole.', category: 'Style', brand: 'Stridewell', price: 110, stock: 44, photo: '1542291026-7eec264c27ff', attributes: { color: 'Red', size: '42' } },
];

function requireConfirmedDatabase(): string {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');

    const database = decodeURIComponent(new URL(url).pathname.slice(1));
    if (process.env.SEED_DATABASE !== database) {
        throw new Error(`Refusing to seed: set SEED_DATABASE=${database} to confirm the target database`);
    }
    return url;
}

async function main() {
    const prisma = new PrismaClient({
        adapter: new PrismaPg({ connectionString: requireConfirmedDatabase() }),
    });

    try {
        const email = process.env.SEED_SHOP_EMAIL?.trim().toLowerCase();
        const shops = await prisma.shopBusiness.findMany({
            where: {
                account: {
                    accountType: AccountType.SHOP,
                    isActive: true,
                    ...(email && { authentication: { email } }),
                },
            },
            select: { accountId: true },
            take: 2,
        });
        if (shops.length === 0) throw new Error('No matching shop. Register one in the web app first');
        if (shops.length > 1) throw new Error('Several shops exist. Set SEED_SHOP_EMAIL to choose one');
        const shopBusinessId = shops[0].accountId;

        const created = await prisma.$transaction(
            async (tx) => {
                const now = Date.now();
                const stamps = { createdAt: now, updatedAt: now };

                const knownCategories = await tx.category.findMany({
                    where: { name: { in: CATEGORIES }, isActive: true },
                    select: { id: true, name: true },
                });
                const categoryIds = new Map(knownCategories.map(({ id, name }) => [name, id]));
                const newCategories = CATEGORIES.filter((name) => !categoryIds.has(name)).map((name) => ({
                    id: randomUUID(),
                    name,
                    sort: CATEGORIES.indexOf(name) + 1,
                    ...stamps,
                }));
                newCategories.forEach(({ id, name }) => categoryIds.set(name, id));
                await tx.category.createMany({ data: newCategories });
                // Every category needs a path to itself; see ProductService.createCategory.
                await tx.categoryClosureTable.createMany({
                    data: newCategories.map(({ id }) => ({ ancestorId: id, descendantId: id, depth: 0, ...stamps })),
                });

                const brandNames = [...new Set(PRODUCTS.map(({ brand }) => brand))];
                await tx.brand.createMany({
                    data: brandNames.map((name) => ({ name, initial: name[0], ...stamps })),
                    skipDuplicates: true,
                });
                const brands = await tx.brand.findMany({
                    where: { name: { in: brandNames } },
                    select: { id: true, name: true },
                });
                const brandIds = new Map(brands.map(({ id, name }) => [name, id]));

                const existing = await tx.spu.findMany({
                    where: { shopBusinessId, name: { in: PRODUCTS.map(({ name }) => name) } },
                    select: { name: true },
                });
                const existingNames = new Set(existing.map(({ name }) => name));
                const rows = PRODUCTS.filter(({ name }) => !existingNames.has(name)).map((product) => ({
                    ...product,
                    spuId: randomUUID(),
                    skuId: randomUUID(),
                    image: `https://images.unsplash.com/photo-${product.photo}?auto=format&fit=crop&w=1400&q=82`,
                }));

                await tx.spu.createMany({
                    data: rows.map((row) => ({
                        id: row.spuId,
                        name: row.name,
                        intro: row.intro,
                        content: row.content,
                        images: [row.image],
                        attributeList: JSON.stringify(row.attributes),
                        brandId: brandIds.get(row.brand)!,
                        categoryId: categoryIds.get(row.category)!,
                        shopBusinessId,
                        isMarketable: true,
                        status: 1,
                        ...stamps,
                    })),
                });
                await tx.sku.createMany({
                    data: rows.map((row) => ({
                        id: row.skuId,
                        spuId: row.spuId,
                        name: row.name,
                        price: row.price,
                        stock: row.stock,
                        image: row.image,
                        images: [row.image],
                        brandName: row.brand,
                        attributes: JSON.stringify(row.attributes),
                        status: 1,
                        ...stamps,
                    })),
                });
                await tx.inventory.createMany({
                    data: rows.map((row) => ({
                        inventoryProductId: row.skuId,
                        inventoryStock: row.stock,
                        inventoryLocation: INVENTORY_LOCATION,
                        shopBusinessId,
                        ...stamps,
                    })),
                });

                return { categories: newCategories.length, products: rows.length, skipped: existing.length };
            },
            { timeout: 30_000 },
        );

        console.log('Seed finished:', created);
    } finally {
        await prisma.$disconnect();
    }
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
