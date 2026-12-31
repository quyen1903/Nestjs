import { PrismaService } from './prisma.service';

describe('PrismaService soft delete', () => {
  it.each([
    ['delete', 'update'],
    ['deleteMany', 'updateMany'],
  ])('turns %s into an %s that deactivates the row', async (method, target) => {
    process.env.DATABASE_URL = 'postgresql://unused:unused@127.0.0.1:1/unused';
    const service = new PrismaService();
    jest.spyOn(service, '$connect').mockResolvedValue(undefined as never);
    await service.onModuleInit();
    const model = service.comment as any;
    const update = jest.fn().mockResolvedValue({});
    Object.defineProperty(model, target, { value: update });

    await model[method]({ where: { id: 'comment-1' } });

    expect(update).toHaveBeenCalledWith({
      where: { id: 'comment-1' },
      data: { isActive: false },
    });
  });
});

describe('PrismaService hard delete', () => {
  it.each(['commentClosureTable', 'cartProduct'])('keeps the real delete for %s', async (name) => {
    process.env.DATABASE_URL = 'postgresql://unused:unused@127.0.0.1:1/unused';
    const service = new PrismaService();
    jest.spyOn(service, '$connect').mockResolvedValue(undefined as never);
    await service.onModuleInit();
    const model = (service as any)[name];
    const updateMany = jest.fn();
    Object.defineProperty(model, 'updateMany', { value: updateMany });

    // No database is available here; only the chosen operation matters.
    await model.deleteMany({ where: {} }).catch(() => undefined);

    expect(updateMany).not.toHaveBeenCalled();
  });
});
