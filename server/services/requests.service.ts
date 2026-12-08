import { and, desc, eq, ilike, or } from 'drizzle-orm'
import { requests, users } from '../db/schema'
import { db } from '../utils/db'
import { canTransitionStatus, type RequestPriority, type RequestStatus, type SessionUser } from '../../shared/types/domain'
import { notificationsService } from './notifications.service'

export const requestsService = {
  async listForUser(user: SessionUser, searchQuery?: string) {
    const conditions = []

    if (user.role === 'Client') {
      if (!user.customerId) return []
      conditions.push(eq(requests.customerId, user.customerId))
    }

    if (searchQuery?.trim()) {
      const q = `%${searchQuery.trim()}%`
      conditions.push(or(ilike(requests.title, q), ilike(requests.description, q)))
    }

    return await db.query.requests.findMany({
      where: conditions.length ? and(...conditions) : undefined,
      orderBy: [desc(requests.createdAt)],
    })
  },

  async getByIdForUser(user: SessionUser, id: number) {
    const request = await db.query.requests.findFirst({
      where: eq(requests.id, id),
    })

    if (!request) {
      throw createError({ statusCode: 404, statusMessage: 'Заявка не найдена' })
    }

    if (user.role === 'Client' && request.customerId !== user.customerId) {
      throw createError({ statusCode: 403, statusMessage: 'Нет доступа к чужой заявке' })
    }

    return request
  },

  async create(
    user: SessionUser,
    input: {
      title: string
      description: string
      priority: RequestPriority
      categoryId: number
      customerId?: number
    },
  ) {
    const targetCustomerId = user.role === 'Client' ? user.customerId : input.customerId
    if (!targetCustomerId) {
      throw createError({ statusCode: 400, statusMessage: 'Не указана организация-клиент' })
    }

    const [created] = await db
      .insert(requests)
      .values({
        title: input.title,
        description: input.description,
        priority: input.priority,
        categoryId: input.categoryId,
        customerId: targetCustomerId,
        authorId: user.id,
        status: 'new',
      })
      .returning()

    return created
  },

  async update(
    user: SessionUser,
    id: number,
    patch: {
      title?: string
      description?: string
      status?: RequestStatus
      priority?: RequestPriority
      assigneeId?: number | null
      expectedUpdatedAt?: string
    },
  ) {
    const existing = await this.getByIdForUser(user, id)

    if (
      patch.expectedUpdatedAt &&
      new Date(existing.updatedAt).toISOString() !== patch.expectedUpdatedAt
    ) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Конфликт изменений: заявка уже была обновлена другим пользователем',
      })
    }

    if (user.role === 'Client') {
      if (patch.assigneeId !== undefined) {
        throw createError({ statusCode: 403, statusMessage: 'Клиент не может назначать исполнителя' })
      }
      if (patch.status && patch.status !== 'closed') {
        throw createError({ statusCode: 403, statusMessage: 'Клиент может только закрыть заявку' })
      }
    }

    if (patch.status && !canTransitionStatus(existing.status, patch.status)) {
      throw createError({
        statusCode: 422,
        statusMessage: `Недопустимый переход статуса: ${existing.status} -> ${patch.status}`,
      })
    }

    if (patch.assigneeId !== undefined && patch.assigneeId !== null) {
      const assignee = await db.query.users.findFirst({
        where: eq(users.id, patch.assigneeId),
      })

      if (!assignee) {
        throw createError({ statusCode: 404, statusMessage: 'Исполнитель не найден' })
      }
      if (!assignee.isActive) {
        throw createError({
          statusCode: 422,
          statusMessage: 'Нельзя назначить деактивированного пользователя исполнителем',
        })
      }
      if (assignee.role === 'Client') {
        throw createError({
          statusCode: 422,
          statusMessage: 'Клиент не может быть исполнителем заявки',
        })
      }

      notificationsService.notify(
        assignee.id,
        `Назначена заявка #${existing.id}`,
        `Вам назначено обращение «${existing.title}»`,
      )
    }

    const { expectedUpdatedAt: _ignored, ...dbPatch } = patch

    const [updated] = await db
      .update(requests)
      .set({
        ...dbPatch,
        updatedAt: new Date(),
      })
      .where(eq(requests.id, id))
      .returning()

    return updated
  },
}
