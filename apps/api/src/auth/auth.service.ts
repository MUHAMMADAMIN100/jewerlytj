import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import * as bcrypt from 'bcryptjs';
import type { AuthTokensDto, UserDto, UserRole } from '@chrono/shared';
import type { User } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Хеширует refresh-токен для хранения.
   *
   * Токен — случайные 48 байт, поэтому перебор невозможен и медленный bcrypt
   * здесь не нужен: он только тормозил бы обновление сессии.
   */
  private hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private toUserDto(user: User): UserDto {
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

  private async issueTokens(user: User): Promise<AuthTokensDto> {
    const accessToken = await this.jwtService.signAsync(
      {
        sub: user.id,
        login: user.login,
        fullName: user.fullName,
        role: user.role,
      },
      {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        // В секундах, а не строкой вида «30m»: число не требует разбора и не
        // зависит от того, как библиотека трактует суффиксы.
        expiresIn: Number(this.config.get<string>('ACCESS_TOKEN_TTL_MINUTES', '30')) * 60,
      },
    );

    const refreshToken = randomBytes(48).toString('base64url');
    const ttlDays = Number(this.config.get<string>('REFRESH_TOKEN_TTL_DAYS', '30'));
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: this.hashRefreshToken(refreshToken),
        expiresAt,
      },
    });

    return { accessToken, refreshToken, user: this.toUserDto(user) };
  }

  async login(login: string, password: string): Promise<AuthTokensDto> {
    const user = await this.prisma.user.findUnique({ where: { login } });

    // Единая формулировка для несуществующего логина, неверного пароля и
    // отключённой учётки: иначе по разнице ответов можно перебирать логины.
    if (!user || !user.active || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new UnauthorizedException('Неверный логин или пароль');
    }

    return this.issueTokens(user);
  }

  async loginWithPin(userId: string, pin: string): Promise<AuthTokensDto> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });

    if (!user?.pinHash || !user.active || !(await bcrypt.compare(pin, user.pinHash))) {
      throw new UnauthorizedException('Неверный PIN');
    }

    return this.issueTokens(user);
  }

  async refresh(refreshToken: string): Promise<AuthTokensDto> {
    const tokenHash = this.hashRefreshToken(refreshToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
      throw new UnauthorizedException('Сессия истекла, войдите заново');
    }
    if (!stored.user.active) {
      throw new UnauthorizedException('Пользователь заблокирован');
    }

    // Одноразовый refresh: старый гасится в тот же момент, когда выдаётся
    // новый, поэтому перехваченный токен нельзя использовать повторно.
    await this.prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    return this.issueTokens(stored.user);
  }

  async logout(refreshToken: string): Promise<void> {
    const tokenHash = this.hashRefreshToken(refreshToken);
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async setPin(userId: string, pin: string): Promise<void> {
    if (/^(\d)\1{3}$/.test(pin)) {
      throw new BadRequestException('PIN из одинаковых цифр слишком простой');
    }
    if (pin === '1234' || pin === '0000') {
      throw new BadRequestException('Этот PIN слишком простой');
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: { pinHash: await bcrypt.hash(pin, 10) },
    });
  }

  async clearPin(userId: string): Promise<void> {
    await this.prisma.user.update({ where: { id: userId }, data: { pinHash: null } });
  }

  async me(userId: string): Promise<UserDto> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Пользователь не найден');
    return this.toUserDto(user);
  }

  /**
   * Список тех, кто может войти по PIN на этом устройстве.
   *
   * Отдаётся без токена — это лишь имена для экрана блокировки. Пароль или PIN
   * всё равно спросят, а показывать список удобнее, чем заставлять набирать
   * логин на телефоне каждую смену.
   */
  async pinCandidates(): Promise<Array<Pick<UserDto, 'id' | 'fullName' | 'role'>>> {
    const users = await this.prisma.user.findMany({
      where: { active: true, pinHash: { not: null } },
      select: { id: true, fullName: true, role: true },
      orderBy: { fullName: 'asc' },
    });
    return users.map((user) => ({ ...user, role: user.role as UserRole }));
  }
}
