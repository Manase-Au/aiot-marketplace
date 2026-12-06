import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { COUNTIES } from '@aiot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../common/decorators';

@ApiTags('catalogue')
@Public()
@Controller('catalogue')
export class CatalogueController {
  constructor(private prisma: PrismaService) {}

  @Get('categories')
  categories() {
    return this.prisma.serviceCategory.findMany({
      where: { active: true }, orderBy: { sortOrder: 'asc' },
      select: { id: true, slug: true, name: true, description: true, subcategories: { where: { active: true }, orderBy: { sortOrder: 'asc' }, select: { id: true, slug: true, name: true, description: true } } },
    });
  }

  @Get('specialisations')
  specialisations() { return this.prisma.specialisation.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { slug: true, name: true } }); }

  @Get('counties')
  counties() { return COUNTIES; }
}
