import { env } from '../../utils/env'

// Shopify Admin API client
export interface ShopifyAdminClient {
  getProduct(productId: string): Promise<ShopifyProduct>
  getProductVariants(productId: string): Promise<ShopifyVariant[]>
  getCustomer(customerId: string): Promise<ShopifyCustomer>
  createCustomer(customer: NewShopifyCustomer): Promise<ShopifyCustomer>
  updateCustomer(customerId: string, data: Partial<ShopifyCustomer>): Promise<ShopifyCustomer>
  createDraftOrder(order: NewDraftOrder): Promise<ShopifyDraftOrder>
  completeDraftOrder(orderId: string): Promise<ShopifyOrder>
  getOrder(orderId: string): Promise<ShopifyOrder>
  getFulfillmentOrders(orderId: string): Promise<FulfillmentOrder[]>
}

export interface ShopifyProduct {
  id: string
  title: string
  handle: string
  description: string
  productType: string
  vendor: string
  variants: ShopifyVariant[]
  images: ShopifyImage[]
  metafields: Metafield[]
}

export interface ShopifyVariant {
  id: string
  title: string
  price: string
  currency: string
  sku: string
  inventoryQuantity: number
  image: ShopifyImage
  selectedOptions: { name: string; value: string }[]
}

export interface ShopifyImage {
  id: string
  src: string
  altText: string
  width: number
  height: number
}

export interface Metafield {
  key: string
  value: string
  type: string
  namespace: string
}

export interface ShopifyCustomer {
  id: string
  email: string
  phone: string
  firstName: string
  lastName: string
  addresses: Address[]
  metafields: Metafield[]
}

export interface Address {
  id: string
  address1: string
  address2: string
  city: string
  province: string
  country: string
  zip: string
  phone: string
}

export interface NewShopifyCustomer {
  email: string
  phone: string
  firstName?: string
  lastName?: string
  addresses?: Address[]
}

export interface NewDraftOrder {
  lineItems: { variantId: string; quantity: number; title?: string }[]
  customerId: string
  note?: string
  metafields?: { key: string; value: string; namespace: string; type: string }[]
}

export interface ShopifyDraftOrder {
  id: string
  orderNumber: number
  status: string
  lineItems: { variantId: string; quantity: number; title: string; price: string }[]
  customer: ShopifyCustomer
  totalPrice: string
  currency: string
}

export interface ShopifyOrder {
  id: string
  orderNumber: number
  name: string
  email: string
  phone: string
  totalPrice: string
  currency: string
  financialStatus: string
  fulfillmentStatus: string
  lineItems: { variantId: string; quantity: number; title: string; price: string }[]
  shippingAddress: Address
  shippingLines: { title: string; price: string }[]
  metafields: Metafield[]
}

export interface FulfillmentOrder {
  id: string
  orderId: string
  status: string
  fulfillAt: string
  lineItems: { id: string; quantity: number; originalFulfillmentOrderLineItems: { id: string }[] }[]
  shippingAddress: Address
}

// GraphQL queries
const PRODUCTS_QUERY = `
  query getProducts($first: Int!) {
    products(first: $first) {
      edges {
        node {
          id
          title
          handle
          description
          productType
          vendor
          images(first: 5) {
            edges {
              node {
                id
                src
                altText
                width
                height
              }
            }
          }
          variants(first: 10) {
            edges {
              node {
                id
                title
                price
                currency
                sku
                inventoryQuantity
                image {
                  id
                  src
                }
                selectedOptions {
                  name
                  value
                }
              }
            }
          }
        }
      }
    }
  }
`

const CUSTOMER_QUERY = `
  query getCustomer($id: ID!) {
    customer(id: $id) {
      id
      email
      phone
      firstName
      lastName
      addresses(first: 5) {
        edges {
          node {
            id
            address1
            address2
            city
            province
            country
            zip
            phone
          }
        }
      }
      metafields(first: 20) {
        edges {
          node {
            key
            value
            type
            namespace
          }
        }
      }
    }
  }
`

const CREATE_CUSTOMER_MUTATION = `
  mutation createCustomer($input: CustomerInput!) {
    customerCreate(input: $input) {
      customer {
        id
        email
        phone
        firstName
        lastName
      }
      userErrors {
        field
        message
      }
    }
  }
`

const UPDATE_CUSTOMER_MUTATION = `
  mutation updateCustomer($id: ID!, $input: CustomerInput!) {
    customerUpdate(id: $id, input: $input) {
      customer {
        id
        email
        phone
        firstName
        lastName
      }
      userErrors {
        field
        message
      }
    }
  }
`

const CREATE_DRAFT_ORDER_MUTATION = `
  mutation draftOrderCreate($input: DraftOrderInput!) {
    draftOrderCreate(input: $input) {
      draftOrder {
        id
        orderNumber
        status
        lineItems(first: 5) {
          edges {
            node {
              variantId
              quantity
              title
              price
            }
          }
        }
        customer {
          id
          email
          phone
        }
        totalPrice
        currency
      }
      userErrors {
        field
        message
      }
    }
  }
`

const COMPLETE_DRAFT_ORDER_MUTATION = `
  mutation draftOrderComplete($id: ID!) {
    draftOrderComplete(id: $id) {
      order {
        id
        orderNumber
        name
        totalPrice
        currency
      }
      userErrors {
        field
        message
      }
    }
  }
`

const GET_ORDER_QUERY = `
  query getOrder($id: ID!) {
    order(id: $id) {
      id
      orderNumber
      name
      email
      phone
      totalPrice
      currency
      financialStatus
      fulfillmentStatus
      lineItems(first: 10) {
        edges {
          node {
            variantId
            quantity
            title
            price
          }
        }
      }
      shippingAddress {
        address1
        address2
        city
        province
        country
        zip
        phone
      }
      shippingLines(first: 5) {
        edges {
          node {
            title
            price
          }
        }
      }
      metafields(first: 10) {
        edges {
          node {
            key
            value
            type
            namespace
          }
        }
      }
    }
  }
`

async function shopifyGraphQL<T>(query: string, variables: Record<string, unknown>, isAdmin = true): Promise<T> {
  const accessToken = isAdmin ? env.SHOPIFY_ADMIN_ACCESS_TOKEN : env.SHOPIFY_STOREFRONT_ACCESS_TOKEN
  const storeUrl = env.SHOPIFY_STORE_URL
  const apiVersion = isAdmin ? env.SHOPIFY_ADMIN_API_VERSION : env.SHOPIFY_API_VERSION

  const response = await fetch(`https://${storeUrl}/admin/api/${apiVersion}/graphql.json`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': accessToken
    },
    body: JSON.stringify({ query, variables })
  })

  if (!response.ok) {
    throw new Error(`Shopify API error: ${response.statusText}`)
  }

  const result = await response.json() as { data?: T; errors?: any[] }
  if (result.errors) {
    throw new Error(`Shopify GraphQL error: ${JSON.stringify(result.errors)}`)
  }

  return result.data as T
}

function normalizeProduct(node: any): ShopifyProduct {
  return {
    id: node.id,
    title: node.title,
    handle: node.handle,
    description: node.description || '',
    productType: node.productType || '',
    vendor: node.vendor || '',
    variants: node.variants.edges.map((e: any) => normalizeVariant(e.node)),
    images: node.images.edges.map((e: any) => normalizeImage(e.node)),
    metafields: node.metafields?.edges?.map((e: any) => ({ key: e.node.key, value: e.node.value, type: e.node.type, namespace: e.node.namespace })) || []
  }
}

function normalizeVariant(node: any): ShopifyVariant {
  return {
    id: node.id,
    title: node.title,
    price: node.price,
    currency: node.currency,
    sku: node.sku || '',
    inventoryQuantity: node.inventoryQuantity || 0,
    image: node.image ? normalizeImage(node.image) : null as any,
    selectedOptions: node.selectedOptions
  }
}

function normalizeImage(node: any): ShopifyImage {
  return {
    id: node.id,
    src: node.src,
    altText: node.altText || '',
    width: node.width || 0,
    height: node.height || 0
  }
}

export const shopifyAdmin: ShopifyAdminClient = {
  async getProduct(productId: string) {
    const query = `
      query getProduct($id: ID!) {
        product(id: $id) {
          id
          title
          handle
          description
          productType
          vendor
          images(first: 5) {
            edges {
              node {
                id
                src
                altText
                width
                height
              }
            }
          }
          variants(first: 10) {
            edges {
              node {
                id
                title
                price
                currency
                sku
                inventoryQuantity
                image {
                  id
                  src
                }
                selectedOptions {
                  name
                  value
                }
              }
            }
          }
        }
      }
    `
    const data = await shopifyGraphQL<any>(query, { id: productId })
    return normalizeProduct(data.product)
  },

  async getProductVariants(productId: string) {
    const product = await this.getProduct(productId)
    return product.variants
  },

  async getCustomer(customerId: string) {
    const data = await shopifyGraphQL<any>(CUSTOMER_QUERY, { id: customerId })
    return data.customer
  },

  async createCustomer(input: NewShopifyCustomer) {
    const data = await shopifyGraphQL<any>(CREATE_CUSTOMER_MUTATION, { input })
    if (data.customerCreate.userErrors.length > 0) {
      throw new Error(data.customerCreate.userErrors[0].message)
    }
    return data.customerCreate.customer
  },

  async updateCustomer(customerId: string, input: Partial<ShopifyCustomer>) {
    const data = await shopifyGraphQL<any>(UPDATE_CUSTOMER_MUTATION, { id: customerId, input })
    if (data.customerUpdate.userErrors.length > 0) {
      throw new Error(data.customerUpdate.userErrors[0].message)
    }
    return data.customerUpdate.customer
  },

  async createDraftOrder(input: NewDraftOrder) {
    const data = await shopifyGraphQL<any>(CREATE_DRAFT_ORDER_MUTATION, { input })
    if (data.draftOrderCreate.userErrors.length > 0) {
      throw new Error(data.draftOrderCreate.userErrors[0].message)
    }
    return data.draftOrderCreate.draftOrder
  },

  async completeDraftOrder(orderId: string) {
    const data = await shopifyGraphQL<any>(COMPLETE_DRAFT_ORDER_MUTATION, { id: orderId })
    if (data.draftOrderComplete.userErrors.length > 0) {
      throw new Error(data.draftOrderComplete.userErrors[0].message)
    }
    return data.draftOrderComplete.order
  },

  async getOrder(orderId: string) {
    const data = await shopifyGraphQL<any>(GET_ORDER_QUERY, { id: orderId })
    return data.order
  },

  async getFulfillmentOrders(orderId: string) {
    const query = `
      query getFulfillmentOrders($orderId: ID!) {
        fulfillmentOrders(first: 5, orderId: $orderId) {
          edges {
            node {
              id
              orderId
              status
              fulfillAt
              lineItems(first: 10) {
                edges {
                  node {
                    id
                    quantity
                    originalFulfillmentOrderLineItems(first: 1) {
                      edges {
                        node {
                          id
                        }
                      }
                    }
                  }
                }
              }
              shippingAddress {
                address1
                city
                province
                country
                zip
                phone
              }
            }
          }
        }
      }
    `
    const data = await shopifyGraphQL<any>(query, { orderId })
    return data.fulfillmentOrders.edges.map((e: any) => e.node)
  }
}