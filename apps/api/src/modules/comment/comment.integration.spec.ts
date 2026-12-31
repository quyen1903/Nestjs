import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from 'src/services/prisma/prisma.service';
import { CommentService } from './comment.service';

// Needs a migrated, disposable database: TEST_DATABASE_URL=postgresql://.../something_test
const url = process.env.TEST_DATABASE_URL;
(url ? describe : describe.skip)('comments (PostgreSQL)', () => {
  const author = randomUUID();
  const other = randomUUID();
  const spuId = randomUUID();
  let prisma: PrismaService;
  let comments: CommentService;

  const write = async (user: string, parent?: string) =>
    (await comments.createComment(user, {
      commentProductId: spuId,
      commentContent: 'Hello',
      commentParentId: parent,
    }))!.id;
  const remove = (user: string, id: string, product = spuId) =>
    comments.deleteComments(user, { id, commentProductId: product });
  const active = (id: string) =>
    prisma.comment.findUnique({ where: { id } });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.onModuleInit();
    comments = new CommentService(prisma, {
      findProduct: (id: string) =>
        prisma.spu.findUnique({ where: { id } }),
    } as any);

    // Foreign keys to unrelated setup data are skipped.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
      await tx.spu.create({
        data: {
          id: spuId,
          name: 'Lamp',
          brandId: randomUUID(),
          categoryId: randomUUID(),
          shopBusinessId: randomUUID(),
        },
      });
      for (const id of [author, other]) {
        await tx.account.create({ data: { id, accountType: 'USER' } });
      }
    });
  });

  afterAll(() => prisma?.$disconnect());

  it('deletes a comment with every reply below it and nothing else', async () => {
    const root = await write(other);
    const target = await write(author, root);
    const reply = await write(other, target);
    const nested = await write(author, reply);
    const sibling = await write(other, root);
    expect((await active(root))?.repliesCount).toBe(2);

    await expect(remove(author, target)).resolves.toMatchObject({
      deletedComment: target,
      deletedDescendants: 2,
    });

    for (const id of [target, reply, nested]) {
      expect(await active(id)).toBeNull();
    }
    expect(await active(sibling)).not.toBeNull();
    expect((await active(root))?.repliesCount).toBe(1);

    await expect(remove(author, target)).rejects.toThrow(NotFoundException);
    expect((await active(root))?.repliesCount).toBe(1);
  });

  it('does not let a user delete the comment of another user', async () => {
    const id = await write(author);
    await expect(remove(other, id)).rejects.toThrow(NotFoundException);
    expect(await active(id)).not.toBeNull();
  });
});
