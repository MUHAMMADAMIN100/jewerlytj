import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { UserRole } from '@chrono/shared';

/** Данные, которые guard кладёт в запрос после проверки токена. */
export interface RequestUser {
  id: string;
  login: string;
  fullName: string;
  role: UserRole;
}

export const IS_PUBLIC_KEY = 'isPublic';
/** Помечает маршрут доступным без токена. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const ROLES_KEY = 'roles';
/** Ограничивает маршрут перечисленными ролями. */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

/** Достаёт текущего пользователя из запроса. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): RequestUser => {
    const request = context.switchToHttp().getRequest<{ user: RequestUser }>();
    return request.user;
  },
);
