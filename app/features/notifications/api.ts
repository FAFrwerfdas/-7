import type { CustomerItem, CategoryItem } from '../../../shared/types/domain'

export const customersApi = {
  listCustomers() {
    return $fetch<CustomerItem[]>('/api/customers')
  },
  listCategories() {
    return $fetch<CategoryItem[]>('/api/categories')
  },
}
