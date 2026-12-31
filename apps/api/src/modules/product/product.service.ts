import { Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
import { PrismaService } from "src/services/prisma/prisma.service";
import { ProducerService } from "src/services/kafka/services/producer.service";
import { ItemProductDTO } from "src/modules/checkout/dto/checkout.dto";
import { ProductSearchResult, ProductWithSkus } from "./interfaces/product.interface";
import { CreateSkuDTO } from "./dto/create-sku.dto";
import { CreateSpuDTO } from "./dto/create-spu.dto";
import { CreateBrandDTO } from "./dto/create-brand.dto";
import { CreateCategoryDTO } from "./dto/create-category.dto";
import { UpdateProductDTO } from "./dto/update-product.dto";
import { Prisma, Sku } from "prisma/generated/prisma";

/** The first SKU is the one shown to the shop and the one updateProduct edits. */
const SKU_ORDER: Prisma.SkuOrderByWithRelationInput[] = [{ createdAt: 'asc' }, { id: 'asc' }];

@Injectable()
export class ProductService {
    constructor( 
        private readonly prismaService: PrismaService,
        private readonly producerService: ProducerService
    ){}


    /**
     * check if we already have spu
     * if spu already existed, we create sku
     * if spu is newly created, we create spu and sku
     * @param spu standard product unit
     * @param sku stock keeping unit
     * @param shopBusinessId shopId
     * @returns base on spu existed or not
     */
    async createProduct(spu: CreateSpuDTO,  sku: CreateSkuDTO, shopBusinessId: string){
        await this.assertCatalogReferences(spu);

        // we check spu existed or not
        const spuExisted =await this.prismaService.spu.findFirst({
            where:{
                name:spu.name,
                categoryId: spu.categoryId,
                brandId: spu.brandId,
                shopBusinessId,
                isActive: true
            }
        });

        // 1.1 once spu existed, we use transaction
        if(spuExisted) {

            const result = await this.prismaService.$transaction(async(tx)=>{
                const skuExists = await tx.sku.findFirst({
                    where: {
                        spuId: spuExisted.id,
                        attributes: sku.attributes,
                    }
                });

                //1.2 once sku existed, throw error
                if (skuExists) throw new BadRequestException('SKU variant already exists for this SPU');

                //1.3 create sku
                const newSKU = await tx.sku.create({ 
                    data: {
                        spuId: spuExisted.id,
                        ...sku
                    }
                });
                await this.createInventory(tx, newSKU, shopBusinessId);

                //return spu and sku
                return { spu: spuExisted, sku: newSKU };
            });

            const topics = this.producerService.getTopics();
            
            await this.producerService.produce({
                topic: topics.PRODUCT_CREATED,
                messages:[
                    {
                        value:JSON.stringify({
                            skuId: result.sku.id,
                            productName: spuExisted.name
                        })
                    }
                ]
            });

            return {spu: result.spu, sku: result.sku};
        }

        // 2 spu are not existed, we create new spu and sku
        const result = await this.prismaService.$transaction(async (tx)=>{
            const newSPU = await tx.spu.create({
                data:{ ...spu, shopBusinessId }
            });
            const newSKU = await tx.sku.create({data: {spuId: newSPU.id,...sku} });
            await this.createInventory(tx, newSKU, shopBusinessId);

            return { newSPU, newSKU };
        })

        const topics = this.producerService.getTopics();

        await this.producerService.produce({
            topic: topics.PRODUCT_CREATED,
            messages:[
                {
                    value:JSON.stringify({
                        skuId: result.newSKU.id,
                        productName: result.newSPU.name
                    })
                }
            ]
        });
        return { spu: result.newSPU, sku: result.newSKU };
    }

    /** Without this check an unknown id surfaces as a database foreign key error. */
    private async assertCatalogReferences({ brandId, categoryId }: Partial<CreateSpuDTO>) {
        if (brandId !== undefined) {
            const brand = await this.prismaService.brand.findFirst({
                where: { id: brandId, isActive: true },
                select: { id: true }
            });
            if (!brand) throw new BadRequestException('Brand not found');
        }

        if (categoryId !== undefined) {
            const category = await this.prismaService.category.findFirst({
                where: { id: categoryId, isActive: true },
                select: { id: true }
            });
            if (!category) throw new BadRequestException('Category not found');
        }
    }

    /** Checkout reserves stock from inventories, so a SKU without a row cannot be ordered. */
    private createInventory(tx: Prisma.TransactionClient, sku: Sku, shopBusinessId: string) {
        const now = BigInt(Date.now());
        return tx.inventory.create({
            data: {
                inventoryProductId: sku.id,
                inventoryStock: sku.stock ?? 0,
                shopBusinessId,
                createdAt: now,
                updatedAt: now,
            }
        });
    }

    async createBrand(body: CreateBrandDTO){
        try {
            return await this.prismaService.brand.create({
                data:{...body}
            })
        } catch (error) {
            throw new BadRequestException('Failed to create brand');
        }
    }

    async findProduct(id: string){
        return await this.prismaService.spu.findUnique({
            where:{id}
        })
    };

    async checkProductByServer(skus: ItemProductDTO[]){
        return await Promise.all(skus.map(
            async (sku)=>{
                if (sku.quantity <= 0) {
                    throw new BadRequestException('Product quantity must be greater than 0');
                }

                const foundProduct = await this.prismaService.sku.findFirst({
                    where:{
                        id: sku.productId,
                        status: 1,
                    },
                    include: {
                        spu: {
                            select: {
                                name: true,
                                shopBusinessId: true,
                                isMarketable: true,
                                status: true,
                            }
                        }
                    }
                })
                if(foundProduct && foundProduct.spu?.isMarketable && foundProduct.spu.status === 1){
                    if ((foundProduct.stock ?? 0) < sku.quantity) {
                        throw new BadRequestException('Not enough SKU stock available');
                    }

                    return{
                        price:foundProduct.price,
                        quantity:sku.quantity,
                        productId:sku.productId,
                        shopId: foundProduct.spu.shopBusinessId,
                        name: foundProduct.name || foundProduct.spu.name,
                    }
                }
            }
        ))
    }

    async updateProduct(
        productId: string,
        shopBusinessId: string,
        payload: UpdateProductDTO
    ){
        await this.assertCatalogReferences(payload);

        const product = await this.prismaService.spu.findFirst(
            {
                where: { 
                    id: productId,
                    shopBusinessId,
                    isActive: true
                },
                include: { skus: { where: { isActive: true }, orderBy: SKU_ORDER } },
            });
        if (!product) throw new NotFoundException('Product not found'); 

        return this.prismaService.$transaction(async(tx)=>{
            const spuFields = ['name', 'intro', 'brandId', 'categoryId', 'images', 'content', 'attributeList', 'afterSalesService'];
            const spuUpdates = Object.keys(payload)
            .filter(key => spuFields.includes(key))
            .reduce((obj, key) => ({ ...obj, [key]: payload[key] }), {});

            let updatedSpu = product;
            if (Object.keys(spuUpdates).length > 0) { 
                updatedSpu = await tx.spu.update({ 
                    where: { id: productId }, 
                    data: { 
                        ...spuUpdates, 
                        updatedAt: Date.now() 
                    },
                    include: { skus: { where: { isActive: true }, orderBy: SKU_ORDER } }
                }); 
            }

            // Update first SKU if SKU fields are provided 
            const skuFields = ['name', 'price', 'stock', 'image', 'images', 'brandName', 'attributes'];
            const skuUpdates = Object.keys(payload) 
            .filter(key => skuFields.includes(key))
            .reduce((obj, key) => ({ ...obj, [key]: payload[key] }), {});

            let updatedSku;
            if (Object.keys(skuUpdates).length > 0 && product.skus.length > 0){
                updatedSku = await tx.sku.update({ 
                    where: { id: product.skus[0].id }, 
                    data: { 
                        ...skuUpdates, 
                        updatedAt: Date.now() 
                    } 
                });

                if (payload.stock !== undefined) {
                    const now = BigInt(Date.now());
                    await tx.inventory.upsert({
                        where: { inventoryProductId: updatedSku.id },
                        update: { inventoryStock: payload.stock, updatedAt: now },
                        create: {
                            inventoryProductId: updatedSku.id,
                            inventoryStock: payload.stock,
                            shopBusinessId,
                            createdAt: now,
                            updatedAt: now,
                        }
                    });
                }
            };

            return { spu: updatedSpu, sku: updatedSku };
        })
    }

    async getListSearchProduct(keySearch: string): Promise<ProductSearchResult[]> {
        const products = await this.prismaService.spu.findMany({
            where: {
                AND: [
                    { isActive: true },
                    { status: 1 }, // Only published products
                    { isMarketable: true },
                    {
                        OR: [
                            { name: keySearch },
                            { intro: keySearch },
                            { content: keySearch }
                        ]
                    }
                ]
            },
            include: {
                skus: {
                    where: { isActive: true },
                    select: { price: true },
                    take: 1
                }
            },
            take: 50
        });

        return products.map(product => ({
            id: product.id,
            name: product.name,
            images: product.images,
            price: product.skus[0]?.price,
            shopId: product.shopBusinessId
        }));
    }

    async findAllDraftsForShop({ shopBusinessId, skip = 0, take = 10 }) {
        return await this.prismaService.spu.findMany({
            where: {
                shopBusinessId,
                status: 0, // Unaudited status indicates draft
                isActive: true
            },
            include: {
                skus: {
                    where: { isActive: true },
                    select: {
                        id: true,
                        name: true,
                        price: true,
                        image: true,
                        stock: true,
                        inventory: { select: { inventoryStock: true } }
                    },
                    orderBy: SKU_ORDER
                },
                brand: {
                    select: { name: true }
                },
                category: {
                    select: { name: true }
                }
            },
            skip,
            take,
            orderBy: { createdAt: 'desc' }
        });
    }

    async findAllPublishForShop({ shopBusinessId, skip = 0, take = 10 }) {
        return await this.prismaService.spu.findMany({
            where: {
                shopBusinessId,
                status: 1, // Reviewed status indicates published
                isMarketable: true, // Published products should be marketable
                isActive: true
            },
            include: {
            skus: {
                where: { isActive: true },
                select: {
                    id: true,
                    name: true,
                    price: true,
                    image: true,
                    stock: true,
                    inventory: { select: { inventoryStock: true } }
                },
                orderBy: SKU_ORDER
            },
            brand: {
                select: { name: true }
            },
            category: {
                select: { name: true }
            }
            },
            skip,
            take,
            orderBy: { createdAt: 'desc' }
        });
    }

    async publishProductByShop({ shopBusinessId, uuid, isDraft = false, isPublished = true }) {
        // Verify the product belongs to the shop
        const product = await this.prismaService.spu.findFirst({
            where: {
                id: uuid,
                shopBusinessId,
                isActive: true
            }
        });

        if (!product) {
            throw new NotFoundException('Product not found or does not belong to this shop');
        }

        return await this.prismaService.spu.update({
            where: { id: uuid },
            data: {
                status: isPublished ? 1 : 0, // 1 = Reviewed/Published, 0 = Draft/Unaudited
                isMarketable: isPublished,
                updatedAt: Date.now()
            },
            include: {
                skus: {
                    where: { isActive: true }
                },
                brand: {
                    select: { name: true }
                },
                category: {
                    select: { name: true }
                }
            }
        });
    }

    async unPublishProductByShop({ shopBusinessId, uuid, isDraft = true, isPublished = false }) {
        // Verify the product belongs to the shop
        const product = await this.prismaService.spu.findFirst({
            where: {
                id: uuid,
                shopBusinessId,
                isActive: true
            }
        });

        if (!product) {
            throw new NotFoundException('Product not found or does not belong to this shop');
        }

        return await this.prismaService.spu.update({
            where: { id: uuid },
            data: {
                status: 0, // Set back to unaudited/draft
                isMarketable: false,
                updatedAt: Date.now()
            },
            include: {
                skus: {
                    where: { isActive: true }
                },
                brand: {
                    select: { name: true }
                },
                category: {
                    select: { name: true }
                }
            }
        });
    }

    async findAllProducts({ take = 50, skip = 0, filter = { isPublished: true } }) {
        const whereCondition: any = {
            isActive: true
        };

        // Apply filters based on the filter parameter
        if (filter.isPublished) {
            whereCondition.status = 1; // Reviewed/Published
            whereCondition.isMarketable = true;
        }

        return await this.prismaService.spu.findMany({
            where: whereCondition,
            select: {
                id: true,
                name: true, // productName equivalent
                images: true, // productThumb equivalent (first image)
                shopBusinessId: true,
                createdAt: true,
                updatedAt: true,
                isMarketable: true,
                skus: {
                    where: { isActive: true },
                    select: {
                        id: true, // the cart is keyed by SKU
                        name: true,
                        price: true, // productPrice equivalent
                        stock: true,
                        status: true,
                        inventory: { select: { inventoryStock: true } }
                    },
                    orderBy: SKU_ORDER,
                    take: 1
                },
                brand: {
                    select: { name: true }
                },
                category: {
                    select: { name: true }
                }
            },
            take,
            skip,
            orderBy: { createdAt: 'desc' }
        });
    }

    async findUniqueProduct(productId: string) {
        const product = await this.prismaService.spu.findUnique({
            where: {
                    id: productId,
                    isActive: true
                },
            include: {
                skus: {
                    where: { isActive: true },
                    include: { inventory: true },
                    orderBy: SKU_ORDER
                },
                brand: true,
                category: true,
                comment: {
                    where: { isActive: true },
                    include: {
                    author: {
                        select: {
                            id: true,
                            profile: {
                                select: {
                                    name: true,
                                    avatar: true
                                }
                            }
                        }
                    }
                    },
                    orderBy: { createdAt: 'desc' }
                }
            }
            
        });

        if (!product) {
            throw new NotFoundException('Product not found');
        }

        return product;
    }

    /**
     * remember here we using full text search
     * inside database, we already index name and intro for faster query.
     * @param keyword keyword to searchj
     * @returns 
     */
    async findProductByname(keyword: string){
        console.log("keyword", keyword)
        const product = await this.prismaService.spu.findMany({
            where:{
                OR:[
                    { name: keyword },
                    { intro: keyword }
                ]
            },
            select:{
                name: true,
                intro: true,
                images: true,
                content: true
            },
            take: 10,//limit
            skip: 0//pagination
        });

        if(!product) throw new BadRequestException ("product you are looking for are not existed");
        
        return product
    }

    async createCategory({ name, parentId, sort }: CreateCategoryDTO) {
        const normalizedName = name.trim();

        if (!normalizedName) {
            throw new BadRequestException('Category name is required');
        }

        return this.prismaService.$transaction(async (tx) => {
            let parentPaths: Array<{ ancestorId: string; depth: number }> = [];

            if (parentId) {
                const parent = await tx.category.findFirst({
                    where: {
                        id: parentId,
                        isActive: true,
                    },
                    select: { id: true },
                });

                if (!parent) {
                    throw new NotFoundException('Parent category not found');
                }

                parentPaths = await tx.categoryClosureTable.findMany({
                    where: {
                        descendantId: parentId,
                        isActive: true,
                    },
                    select: {
                        ancestorId: true,
                        depth: true,
                    },
                });

                // Older categories may exist without their required self path.
                if (!parentPaths.some((path) => path.ancestorId === parentId)) {
                    parentPaths.push({ ancestorId: parentId, depth: 0 });
                }
            }

            const category = await tx.category.create({
                data: {
                    name: normalizedName,
                    sort,
                },
            });

            await tx.categoryClosureTable.createMany({
                data: [
                    {
                        ancestorId: category.id,
                        descendantId: category.id,
                        depth: 0,
                    },
                    ...parentPaths.map((path) => ({
                        ancestorId: path.ancestorId,
                        descendantId: category.id,
                        depth: path.depth + 1,
                    })),
                ],
            });

            return category;
        });
    }
}
