import { env } from '../../utils/env'

// Shopify Storefront API client
export interface StorefrontProduct {
  id: string
  title: string
  handle: string
  description: string
  images: { edges: { node: { url: string; altText: string } }[] }[]
  variants: {
    edges: {
      node: {
        id: string
        title: string
        price: { amount: string; currencyCode: string }
        sku: string
        selectedOptions: { name: string; value: string }[]
      }
    }[]
  }
}

async function storefrontGraphQL<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const accessToken = env.SHOPIFY_STOREFRONT_ACCESS_TOKEN
  const storeUrl = env.SHOPIFY_STORE_URL
  const apiVersion = env.SHOPIFY_API_VERSION

  const response = await fetch(`https://${storeUrl}/api/${apiVersion}/graphql.json`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Storefront-Access-Token': accessToken
    },
    body: JSON.stringify({ query, variables })
  })

  if (!response.ok) {
    throw new Error(`Storefront API error: ${response.statusText}`)
  }

  const result = await response.json() as { data?: T; errors?: any[] }
  if (result.errors) {
    throw new Error(`Storefront GraphQL error: ${JSON.stringify(result.errors)}`)
  }

  return result.data as T
}

export const storefrontClient = {
  async getProducts(first: number = 10) {
    const query = `
      query getProducts($first: Int!) {
        products(first: $first) {
          edges {
            node {
              id
              title
              handle
              description
              images(first: 5) {
                edges {
                  node {
                    url
                    altText
                  }
                }
              }
              variants(first: 10) {
                edges {
                  node {
                    id
                    title
                    price {
                      amount
                      currencyCode
                    }
                    sku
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

    const data = await storefrontGraphQL<any>(query, { first })
    return data.products.edges.map((e: any) => ({
      id: e.node.id,
      title: e.node.title,
      handle: e.node.handle,
      description: e.node.description || '',
      images: e.node.images.edges.map((img: any) => ({
        id: img.node.url,
        src: img.node.url,
        altText: img.node.altText || ''
      })),
      variants: e.node.variants.edges.map((v: any) => ({
        id: v.node.id,
        title: v.node.title,
        price: v.node.price?.amount || '0',
        currency: v.node.price?.currencyCode || 'INR',
        sku: v.node.sku || '',
        selectedOptions: v.node.selectedOptions
      }))
    }))
  },

  // FEAT-5: Create a Shopify cart with book_project_id attribute → returns checkoutUrl
  async cartCreate(variantId: string, bookId: string, quantity: number = 1): Promise<{ cartId: string; checkoutUrl: string }> {
    const query = `
      mutation cartCreate($input: CartInput!) {
        cartCreate(input: $input) {
          cart {
            id
            checkoutUrl
          }
          userErrors {
            field
            message
          }
        }
      }
    `
    const variables = {
      input: {
        lines: [{ merchandiseId: variantId, quantity }],
        attributes: [
          { key: 'book_project_id', value: bookId }
        ]
      }
    }

    const data = await storefrontGraphQL<any>(query, variables)
    const errors = data?.cartCreate?.userErrors
    if (errors?.length) {
      throw new Error(`Cart create error: ${errors.map((e: any) => e.message).join(', ')}`)
    }
    const cart = data?.cartCreate?.cart
    return { cartId: cart.id, checkoutUrl: cart.checkoutUrl }
  },

  async getProduct(productId: string) {
    const query = `
      query getProduct($id: ID!) {
        product(id: $id) {
          id
          title
          handle
          description
          images(first: 5) {
            edges {
              node {
                url
                altText
              }
            }
          }
          variants(first: 10) {
            edges {
              node {
                id
                title
                price {
                  amount
                  currencyCode
                }
                sku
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

    const data = await storefrontGraphQL<any>(query, { id: productId })
    const p = data.product
    return {
      id: p.id,
      title: p.title,
      handle: p.handle,
      description: p.description || '',
      images: p.images.edges.map((img: any) => ({
        id: img.node.url,
        src: img.node.url,
        altText: img.node.altText || ''
      })),
      variants: p.variants.edges.map((v: any) => ({
        id: v.node.id,
        title: v.node.title,
        price: v.node.price?.amount || '0',
        currency: v.node.price?.currencyCode || 'INR',
        sku: v.node.sku || '',
        selectedOptions: v.node.selectedOptions
      }))
    }
  }
}