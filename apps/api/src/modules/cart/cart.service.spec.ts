import { CartService } from './cart.service';

describe('CartService.getListUserCart', () => {
  const cartItem = {
    id: 'item-1',
    cartId: 'cart-1',
    productId: 'sku-1',
    shopId: 'shop-1',
    quantity: 2,
    name: 'Stored name',
    price: 10,
  };
  const sku = {
    id: 'sku-1',
    price: 15,
    stock: 100,
    status: 1,
    image: null,
    images: [],
    inventory: { inventoryStock: 3 },
    spu: {
      id: 'spu-1',
      name: 'Product',
      images: ['https://example.com/a.jpg'],
      isMarketable: true,
      status: 1,
    },
  };

  function setup(options: { cart?: object | null; skus?: object[] } = {}) {
    const prisma = {
      cart: {
        findUnique: jest
          .fn()
          .mockResolvedValue(
            options.cart === undefined ? { id: 'cart-1' } : options.cart,
          ),
      },
      cartProduct: { findMany: jest.fn().mockResolvedValue([cartItem]) },
      sku: { findMany: jest.fn().mockResolvedValue(options.skus ?? [sku]) },
    };
    return { prisma, service: new CartService(prisma as any) };
  }

  it('reads only the cart of the given user', async () => {
    const { prisma, service } = setup();
    await service.getListUserCart('user-1');

    expect(prisma.cart.findUnique).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(prisma.cartProduct.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { cartId: 'cart-1', isActive: true } }),
    );
  });

  it('returns an empty list when the user has no cart', async () => {
    const { prisma, service } = setup({ cart: null });

    await expect(service.getListUserCart('user-1')).resolves.toEqual([]);
    expect(prisma.cartProduct.findMany).not.toHaveBeenCalled();
  });

  it('adds the current price, image, and lowest stock figure', async () => {
    const { service } = setup();

    await expect(service.getListUserCart('user-1')).resolves.toEqual([
      expect.objectContaining({
        productId: 'sku-1',
        quantity: 2,
        price: 15,
        spuId: 'spu-1',
        productName: 'Product',
        image: 'https://example.com/a.jpg',
        stock: 3,
        isAvailable: true,
      }),
    ]);
  });

  it.each([
    ['deleted', []],
    ['disabled', [{ ...sku, status: 0 }]],
    ['unpublished', [{ ...sku, spu: { ...sku.spu, isMarketable: false } }]],
  ])('keeps a %s product in the cart as unavailable', async (_case, skus) => {
    const { service } = setup({ skus });

    await expect(service.getListUserCart('user-1')).resolves.toEqual([
      expect.objectContaining({ price: 10, stock: 0, isAvailable: false }),
    ]);
  });
});
