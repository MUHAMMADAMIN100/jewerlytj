import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import type { User } from '@prisma/client';
import type { CreateUserInput, UpdateUserInput, UserDto, UserRole } from '@chrono/shared';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  private toDto(user: User): UserDto {
    return {
      id: user.id,
      login: user.login,
      fullName: user.fullName,
      role: user.role as UserRole,
      active: user.active,
      hasPin: user.pinHash !== null,
      createdAt: user.createdAt.toISOString(),
    };
  }

  async list(): Promise<UserDto[]> {
    const users = await this.prisma.user.findMany({ orderBy: { createdAt: 'asc' } });
    return users.map((user) => this.toDto(user));
  }

  async create(input: CreateUserInput): Promise<UserDto> {
    const existing = await this.prisma.user.findUnique({ where: { login: input.login } });
    if (existing) throw new ConflictException('Такой логин уже занят');

    const user = await this.prisma.user.create({
      data: {
        login: input.login,
        fullName: input.fullName,
        role: input.role,
        passwordHash: await bcrypt.hash(input.password, 10),
      },
    });

    return this.toDto(user);
  }

  async update(id: string, input: UpdateUserInput, actorId: string): Promise<UserDto> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Пользователь не найден');

    // Владелец не должен нечаянно отобрать права у самого себя и остаться без
    // доступа к настройкам магазина.
    if (id === actorId && (input.role === 'CASHIER' || input.active === false)) {
      throw new BadRequestException('Нельзя разжаловать или заблокировать самого себя');
    }

    if (user.role === 'OWNER' && (input.role === 'CASHIER' || input.active === false)) {
      const owners = await this.prisma.user.count({ where: { role: 'OWNER', active: true } });
      if (owners <= 1) {
        throw new BadRequestException('В системе должен остаться хотя бы один владелец');
      }
    }

    const data: Record<string, unknown> = {};
    if (input.fullName !== undefined) data.fullName = input.fullName;
    if (input.role !== undefined) data.role = input.role;
    if (input.active !== undefined) data.active = input.active;
    if (input.password !== undefined) {
      data.passwordHash = await bcrypt.hash(input.password, 10);
      // Смена пароля сбрасывает PIN: иначе старый PIN остался бы обходным
      // путём для того, у кого пароль отобрали.
      data.pinHash = null;
    }

    const updated = await this.prisma.user.update({ where: { id }, data });
    return this.toDto(updated);
  }

  async resetPin(id: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Пользователь не найден');
    await this.prisma.user.update({ where: { id }, data: { pinHash: null } });
  }
}
