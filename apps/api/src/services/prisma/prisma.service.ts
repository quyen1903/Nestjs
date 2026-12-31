import { INestApplication, Injectable, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from 'prisma/generated/prisma';
import { PRE_FILTER_OPERATIONS } from '../../shared/constants/prisma.constant';
import { addCreationTimestamps, addUpdationTimestamps } from '../../shared/helpers/add-timestamp.helper';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';

/** Join tables and some other models have no isActive or timestamp columns. */
function hasField(model: string, field: string): boolean {
    return field in ((Prisma as any)[`${model}ScalarFieldEnum`] ?? {});
}

/** Cart items are temporary, and a removed row would keep blocking the unique (cart, product) key. */
const HARD_DELETE_MODELS: string[] = [Prisma.ModelName.CartProduct];

/**
 * Replaces delete with an isActive update. The extension context keeps the update inside the
 * caller's transaction. Models without isActive and
 * HARD_DELETE_MODELS keep the real delete.
 */
function softDeleteMethods(): Record<string, never> {
    const methods = {
        delete(args: any): any {
            return (Prisma.getExtensionContext(this) as any).update({
                ...args,
                data: { isActive: false },
            });
        },
        deleteMany(args: any = {}): any {
            return (Prisma.getExtensionContext(this) as any).updateMany({
                ...args,
                data: { isActive: false },
            });
        },
    };
    return Object.fromEntries(
        Object.values(Prisma.ModelName)
            .filter((model) => hasField(model, 'isActive') && !HARD_DELETE_MODELS.includes(model))
            .map((model) => [model[0].toLowerCase() + model.slice(1), methods as never]),
    );
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
    constructor() {
        const pool = new Pool({ 
            connectionString: process.env.DATABASE_URL!,
            max: 20,
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 20000,
        });
        const adapter = new PrismaPg(pool);

        super({
            adapter,
            log: ['query', 'info', 'warn', 'error'],
        });
    }

    async onModuleInit() {
        await this.$connect();

        Object.assign(
            this,
            this.$extends({
                model: softDeleteMethods(),
                query: {
                    $allModels: {
                        async $allOperations({ operation, args, query, model }) {
                            const filteredWhereConditions = {
                                ...(args as any).where,
                                ...(hasField(model, 'isActive') && { isActive: true }),
                            };
                            const hasTimestamps = hasField(model, 'createdAt') && hasField(model, 'updatedAt');
                            const withCreation = (data: any) => (hasTimestamps ? addCreationTimestamps(data) : data);
                            const withUpdate = (data: any) => (hasTimestamps ? addUpdationTimestamps(data) : data);

                            switch (operation) {
                                case 'create':
                                    return query({
                                        ...args,
                                        data: withCreation(args.data),
                                    });
                                case 'createMany':
                                    return query({
                                        ...args,
                                        data: (args.data as unknown[]).map((item: unknown) => withCreation(item)),
                                    });
                                case 'update':
                                case 'updateMany':
                                    return query({
                                        ...args,
                                        where: filteredWhereConditions,
                                        data: withUpdate(args.data),
                                    });
                                default:
                                    if (PRE_FILTER_OPERATIONS.includes(operation)) {
                                        const filteredArgs = {
                                            ...args,
                                            where: filteredWhereConditions,
                                        } as typeof args;
                                        return query(filteredArgs);
                                    }
                                    return query(args);
                            }
                        },
                    },
                },
            }),
        );
    }

    async onModuleDestroy() {
        await this.$disconnect();
    }

    async gracefulShutdown(application: INestApplication) {
        this.$on('beforeExit' as never, async () => {
            await application.close();
        });
    }
}
