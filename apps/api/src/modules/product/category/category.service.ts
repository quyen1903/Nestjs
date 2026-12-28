import { Injectable } from '@nestjs/common';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { PrismaService } from 'src/services/prisma/prisma.service';

@Injectable()
export class CategoryService {
    constructor(private readonly prismaService: PrismaService) {}

    create(createCategoryDto: CreateCategoryDto) {
        return 'This action adds a new category';
    }

    findAll() {
        return this.prismaService.category.findMany({
            where: { isActive: true },
            select: { id: true, name: true },
            orderBy: [{ sort: 'asc' }, { name: 'asc' }],
        });
    }

    findOne(id: number) {
        return `This action returns a #${id} category`;
    }

    update(id: number, updateCategoryDto: UpdateCategoryDto) {
        return `This action updates a #${id} category`;
    }

    remove(id: number) {
        return `This action removes a #${id} category`;
    }
}
