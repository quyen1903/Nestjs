import { IntersectionType, OmitType, PartialType } from '@nestjs/swagger';
import { CreateSkuDTO } from './create-sku.dto';
import { CreateSpuDTO } from './create-spu.dto';

/** Publication state is changed through the publish and unpublish routes only. */
export class UpdateProductDTO extends PartialType(
    IntersectionType(
        OmitType(CreateSpuDTO, ['shopBusinessId', 'isMarketable', 'status'] as const),
        OmitType(CreateSkuDTO, ['name', 'status'] as const),
    ),
) {}
