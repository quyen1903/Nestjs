import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ProductService } from './product.service';

describe('ProductService', () => {
  const producerService = {
    getTopics: jest.fn(),
    produce: jest.fn(),
  };

  it('preserves requested quantity when checking products by server', async () => {
    const prismaService = {
      sku: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'sku-1',
          name: 'Server SKU',
          price: 25,
          stock: 10,
          spu: {
            name: 'Server Product',
            shopBusinessId: 'shop-1',
            isMarketable: true,
            status: 1,
          },
        }),
      },
    };
    const service = new ProductService(
      prismaService as any,
      producerService as any,
    );

    await expect(
      service.checkProductByServer([
        { productId: 'sku-1', quantity: 2, price: 999 },
      ]),
    ).resolves.toEqual([
      {
        price: 25,
        quantity: 2,
        productId: 'sku-1',
        shopId: 'shop-1',
        name: 'Server SKU',
      },
    ]);
  });

  it('rejects requested quantity above SKU stock', async () => {
    const prismaService = {
      sku: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'sku-1',
          name: 'Server SKU',
          price: 25,
          stock: 1,
          spu: {
            name: 'Server Product',
            shopBusinessId: 'shop-1',
            isMarketable: true,
            status: 1,
          },
        }),
      },
    };
    const service = new ProductService(
      prismaService as any,
      producerService as any,
    );

    await expect(
      service.checkProductByServer([{ productId: 'sku-1', quantity: 2 } as any]),
    ).rejects.toThrow(BadRequestException);
  });

  describe('shop product writes', () => {
    const spu = { name: 'Lamp', brandId: 'brand-1', categoryId: 'category-1' } as any;
    const sku = { name: 'Lamp - Standard', price: 89, stock: 7, attributes: '{}' } as any;

    const setup = () => {
      const tx = {
        spu: {
          create: jest.fn().mockResolvedValue({ id: 'spu-1', name: 'Lamp' }),
          update: jest.fn(),
        },
        sku: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: 'sku-1', stock: 7 }),
          update: jest.fn().mockResolvedValue({ id: 'sku-1' }),
        },
        inventory: { create: jest.fn(), upsert: jest.fn() },
      };
      const prismaService = {
        brand: { findFirst: jest.fn().mockResolvedValue({ id: 'brand-1' }) },
        category: { findFirst: jest.fn().mockResolvedValue({ id: 'category-1' }) },
        spu: { findFirst: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn(async (callback) => callback(tx)),
      };
      const service = new ProductService(prismaService as any, {
        getTopics: () => ({}),
        produce: jest.fn(),
      } as any);
      return { tx, prismaService, service };
    };

    it('creates inventory for the authenticated shop together with a new product', async () => {
      const { tx, service } = setup();

      await service.createProduct({ ...spu, shopBusinessId: 'other-shop' }, sku, 'shop-1');

      expect(tx.spu.create.mock.calls[0][0].data.shopBusinessId).toBe('shop-1');
      expect(tx.inventory.create.mock.calls[0][0].data).toMatchObject({
        inventoryProductId: 'sku-1',
        inventoryStock: 7,
        shopBusinessId: 'shop-1',
      });
    });

    it('creates inventory when adding a variant to an existing product', async () => {
      const { tx, prismaService, service } = setup();
      prismaService.spu.findFirst.mockResolvedValue({ id: 'spu-1', name: 'Lamp' });

      await service.createProduct(spu, sku, 'shop-1');

      expect(tx.spu.create).not.toHaveBeenCalled();
      expect(tx.inventory.create).toHaveBeenCalledTimes(1);
    });

    it.each(['brand', 'category'] as const)('rejects an unknown %s before writing', async (model) => {
      const { prismaService, service } = setup();
      prismaService[model].findFirst.mockResolvedValue(null);

      await expect(service.createProduct(spu, sku, 'shop-1')).rejects.toThrow(BadRequestException);
      expect(prismaService.$transaction).not.toHaveBeenCalled();
    });

    it('denies updating a product of another shop', async () => {
      const { prismaService, service } = setup();

      await expect(service.updateProduct('spu-1', 'shop-2', { price: 5 })).rejects.toThrow(NotFoundException);
      expect(prismaService.spu.findFirst.mock.calls[0][0].where).toMatchObject({
        id: 'spu-1',
        shopBusinessId: 'shop-2',
      });
      expect(prismaService.$transaction).not.toHaveBeenCalled();
    });

    it('updates inventory only when stock is part of the update', async () => {
      const { tx, prismaService, service } = setup();
      prismaService.spu.findFirst.mockResolvedValue({ id: 'spu-1', skus: [{ id: 'sku-1' }] });

      await service.updateProduct('spu-1', 'shop-1', { price: 99 });
      expect(tx.inventory.upsert).not.toHaveBeenCalled();

      await service.updateProduct('spu-1', 'shop-1', { stock: 0 });
      expect(tx.inventory.upsert.mock.calls[0][0].update.inventoryStock).toBe(0);
    });
  });

  it('creates a root category and its self closure path', async () => {
    const tx = {
      category: {
        create: jest.fn().mockResolvedValue({ id: 'category-1', name: 'Smartphones', sort: 100 }),
      },
      categoryClosureTable: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prismaService = {
      $transaction: jest.fn(async (callback) => callback(tx)),
    };
    const service = new ProductService(prismaService as any, producerService as any);

    await expect(
      service.createCategory({ name: '  Smartphones  ', sort: 100 }),
    ).resolves.toEqual({ id: 'category-1', name: 'Smartphones', sort: 100 });
    expect(tx.category.create).toHaveBeenCalledWith({
      data: { name: 'Smartphones', sort: 100 },
    });
    expect(tx.categoryClosureTable.createMany).toHaveBeenCalledWith({
      data: [{ ancestorId: 'category-1', descendantId: 'category-1', depth: 0 }],
    });
  });

  it('copies parent ancestor paths when creating a child category', async () => {
    const tx = {
      category: {
        findFirst: jest.fn().mockResolvedValue({ id: 'parent-1' }),
        create: jest.fn().mockResolvedValue({ id: 'category-1', name: 'Smartphones' }),
      },
      categoryClosureTable: {
        findMany: jest.fn().mockResolvedValue([
          { ancestorId: 'root-1', depth: 1 },
          { ancestorId: 'parent-1', depth: 0 },
        ]),
        createMany: jest.fn().mockResolvedValue({ count: 3 }),
      },
    };
    const prismaService = {
      $transaction: jest.fn(async (callback) => callback(tx)),
    };
    const service = new ProductService(prismaService as any, producerService as any);

    await service.createCategory({ name: 'Smartphones', parentId: 'parent-1' });

    expect(tx.categoryClosureTable.createMany).toHaveBeenCalledWith({
      data: [
        { ancestorId: 'category-1', descendantId: 'category-1', depth: 0 },
        { ancestorId: 'root-1', descendantId: 'category-1', depth: 2 },
        { ancestorId: 'parent-1', descendantId: 'category-1', depth: 1 },
      ],
    });
  });

  it('rejects a missing parent category', async () => {
    const tx = {
      category: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const prismaService = {
      $transaction: jest.fn(async (callback) => callback(tx)),
    };
    const service = new ProductService(prismaService as any, producerService as any);

    await expect(
      service.createCategory({ name: 'Smartphones', parentId: 'missing-parent' }),
    ).rejects.toThrow(NotFoundException);
  });
});
