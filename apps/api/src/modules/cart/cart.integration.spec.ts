import { randomUUID } from 'node:crypto';
import { PrismaService } from 'src/services/prisma/prisma.service';
import { CartService } from './cart.service';

// Needs a migrated, disposable database: TEST_DATABASE_URL=postgresql://.../something_test
const url = process.env.TEST_DATABASE_URL;
(url ? describe : describe.skip)('cart (PostgreSQL)', () => {
  const userId = randomUUID();
  const otherUserId = randomUUID();
  const shopId = randomUUID();
  const skuId = randomUUID();
  let prisma: PrismaService;
  let cart: CartService;

  const add = (quantity: number, user = userId) =>
    cart.addToCart(user, { productId: skuId, quantity });
  const quantities = async (user = userId) =>
    (await cart.getListUserCart(user)).map((item) => item.quantity);
  const setQuantity = (quantity: number) =>
    cart.update(userId, [
      { shopId, version: 0, itemProducts: [{ productId: skuId, quantity }] },
    ]);

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.onModuleInit();
    cart = new CartService(prisma);

    // Only the tables under test matter, so foreign keys to unrelated setup data are skipped.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
      const spu = await tx.spu.create({
        data: {
          name: 'Lamp',
          brandId: randomUUID(),
          categoryId: randomUUID(),
          shopBusinessId: shopId,
          isMarketable: true,
          status: 1,
        },
      });
      await tx.sku.create({
        data: { id: skuId, name: 'Lamp', price: 40, spuId: spu.id },
      });
      await tx.inventory.create({
        data: {
          inventoryProductId: skuId,
          inventoryStock: 7,
          shopBusinessId: shopId,
        },
      });
      for (const id of [userId, otherUserId]) {
        await tx.cart.create({ data: { userId: id } });
      }
    });
  });

  afterAll(() => prisma?.$disconnect());

  it('removes an item and lets the user add it again', async () => {
    await add(2);
    await add(1);
    expect(await quantities()).toEqual([3]);

    await expect(cart.deleteUserCart(userId, skuId)).resolves.toEqual({
      deleted: true,
      countProduct: 0,
    });
    // No filter on is_active: the row itself must be gone.
    const rows = await prisma.$queryRaw`
      SELECT id FROM cart_products WHERE "cart_product_productId" = ${skuId}
    `;
    expect(rows).toEqual([]);

    await add(4);
    expect(await cart.getListUserCart(userId)).toEqual([
      expect.objectContaining({ quantity: 4, price: 40, stock: 7 }),
    ]);
  });

  it('removes an item when its quantity is set to 0', async () => {
    await setQuantity(5);
    expect(await quantities()).toEqual([5]);
    await setQuantity(0);
    expect(await quantities()).toEqual([]);
  });

  it('does not remove the item from the cart of another user', async () => {
    await add(1);
    await add(2, otherUserId);
    await cart.deleteUserCart(userId, skuId);
    expect(await quantities(otherUserId)).toEqual([2]);
  });

  it('undoes a removal when the surrounding transaction fails', async () => {
    await add(3);
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.cartProduct.deleteMany({ where: { productId: skuId } });
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await quantities()).toEqual([3]);
  });
});
