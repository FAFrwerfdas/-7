export interface SystemNotification {
  id: number
  userId: number
  title: string
  message: string
  read: boolean
  createdAt: string
}

const notificationsStore: SystemNotification[] = []
let nextId = 1

export const notificationsService = {
  notify(userId: number, title: string, message: string): SystemNotification {
    const item: SystemNotification = {
      id: nextId++,
      userId,
      title,
      message,
      read: false,
      createdAt: new Date().toISOString(),
    }
    notificationsStore.unshift(item)
    return item
  },

  listForUser(userId: number): SystemNotification[] {
    return notificationsStore.filter(n => n.userId === userId).slice(0, 20)
  },
}
