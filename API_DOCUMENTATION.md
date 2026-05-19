# PhotoBook Backend — API & Database Documentation
**Version:** 1.0.0  
**Base URL:** `http://localhost:3000` (dev) / `https://your-domain.com` (prod)  
**Content-Type:** `application/json` for all requests and responses  

---

## Table of Contents

1. [Authentication](#1-authentication)
2. [Photos](#2-photos)
3. [Books](#3-books)
4. [QR Codes](#4-qr-codes)
5. [Flipbook (Public)](#5-flipbook-public)
6. [Orders](#6-orders)
7. [Shopify / Checkout](#7-shopify--checkout)
8. [AI Features](#8-ai-features)
9. [Health Check](#9-health-check)
10. [Database Schema](#10-database-schema)
11. [Data Types Reference](#11-data-types-reference)
12. [Error Format](#12-error-format)
13. [Auth Flow Diagrams](#13-auth-flow-diagrams)

---

## Authentication

All protected endpoints require a Bearer token in the `Authorization` header:

```
Authorization: Bearer <token>
```

Tokens are JWTs issued on login. They expire in **7 days**. Use the refresh endpoint to renew.

---

## 1. Authentication

### 1.1 Send OTP (Phone)
Send a 6-digit OTP to a phone number. In development mode, the OTP is printed to the server console.

```
POST /api/auth/send-otp
```

**Auth Required:** No

**Request Body:**
```json
{
  "phone": "+919876543210"
}
```

| Field   | Type   | Required | Description                              |
|---------|--------|----------|------------------------------------------|
| `phone` | string | ✅       | E.164 format (e.g. `+919876543210`)      |

**Success Response `200`:**
```json
{
  "success": true,
  "message": "OTP sent successfully"
}
```

**Error Responses:**
| Code | Reason |
|------|--------|
| `400` | Invalid phone format |
| `500` | OTP delivery failed (production only) |

---

### 1.2 Verify OTP
Verify the OTP and receive a JWT session token.

```
POST /api/auth/verify
```

**Auth Required:** No

**Request Body:**
```json
{
  "phone": "+919876543210",
  "code": "123456"
}
```

| Field   | Type   | Required | Description         |
|---------|--------|----------|---------------------|
| `phone` | string | ✅       | Same phone as step 1 |
| `code`  | string | ✅       | 6-digit OTP code    |

**Success Response `200`:**
```json
{
  "token": "eyJhbGciOiJIUzI1NiJ9...",
  "user": {
    "id": "abc123",
    "phone": "+919876543210",
    "email": null,
    "name": null
  }
}
```

**Error Responses:**
| Code | Reason |
|------|--------|
| `400` | Invalid or expired OTP / OTP already used |

---

### 1.3 Send Magic Link (Email)
Send a one-time sign-in link to the user's email. The link expires in **15 minutes**.

```
POST /api/auth/email/send
```

**Auth Required:** No

**Request Body:**
```json
{
  "email": "user@example.com"
}
```

**Success Response `200`:**
```json
{
  "success": true,
  "message": "Magic link sent to your email"
}
```

**Error Responses:**
| Code | Reason |
|------|--------|
| `400` | Invalid email format |
| `500` | Email delivery failed (production only) |

---

### 1.4 Verify Magic Link
Called when the user clicks the magic link in their email. Typically called by the frontend when the user lands on `/auth/email?token=...`.

```
GET /api/auth/email/verify?token=<token>
```

**Auth Required:** No

**Query Params:**
| Param   | Type   | Required | Description                 |
|---------|--------|----------|-----------------------------|
| `token` | string | ✅       | JWT from the magic link URL |

**Success Response `200`:**
```json
{
  "token": "eyJhbGciOiJIUzI1NiJ9...",
  "user": {
    "id": "abc123",
    "phone": null,
    "email": "user@example.com",
    "name": null
  }
}
```

**Error Responses:**
| Code | Reason |
|------|--------|
| `400` | Missing token / Invalid token / Link already used / Expired |

---

### 1.5 Google Sign-In
Authenticate using a Google ID token (from Google Identity Services on the frontend).

```
POST /api/auth/google
```

**Auth Required:** No

**Request Body:**
```json
{
  "idToken": "<Google ID Token from frontend>"
}
```

**Success Response `200`:**
```json
{
  "token": "eyJhbGciOiJIUzI1NiJ9...",
  "user": {
    "id": "abc123",
    "phone": null,
    "email": "user@gmail.com",
    "name": "John Doe"
  }
}
```

**Error Responses:**
| Code | Reason |
|------|--------|
| `401` | Invalid Google token |
| `503` | Google Sign-In not configured on server |

---

### 1.6 Get Current User
Returns the currently authenticated user's profile.

```
GET /api/auth/me
```

**Auth Required:** ✅ Yes

**Success Response `200`:**
```json
{
  "user": {
    "id": "abc123",
    "phone": "+919876543210",
    "email": "user@example.com",
    "name": "John Doe",
    "shopifyCustomerId": "gid://shopify/Customer/123",
    "createdAt": "2025-01-01T00:00:00.000Z",
    "updatedAt": "2025-01-01T00:00:00.000Z"
  }
}
```

**Error Responses:**
| Code | Reason |
|------|--------|
| `401` | Missing or invalid token |

---

### 1.7 Refresh Token
Exchange a valid (or recently expired) JWT for a fresh one. Does NOT extend the session — the underlying session must still be valid in the database.

```
POST /api/auth/refresh
```

**Auth Required:** ✅ Yes (pass the existing token)

**Request Body:** None

**Success Response `200`:**
```json
{
  "token": "eyJhbGciOiJIUzI1NiJ9..."
}
```

**Error Responses:**
| Code | Reason |
|------|--------|
| `401` | Invalid token / Session expired or not found |

---

### 1.8 Logout
Invalidates the current session server-side.

```
POST /api/auth/logout
```

**Auth Required:** ✅ Yes

**Request Body:** None

**Success Response `200`:**
```json
{
  "success": true
}
```

---

## 2. Photos

### 2.1 Get Presigned Upload URL
Generate a presigned S3/R2 URL for direct browser-to-storage upload. Use this to upload photos without routing through the backend server.

```
POST /api/photos/upload-url
```

**Auth Required:** ✅ Yes

**Request Body:**
```json
{
  "filename": "vacation.jpg",
  "mimeType": "image/jpeg"
}
```

| Field      | Type   | Required | Description                             |
|------------|--------|----------|-----------------------------------------|
| `filename` | string | ✅       | Original filename with extension        |
| `mimeType` | string | ✅       | MIME type (e.g. `image/jpeg`, `image/png`) |

**Success Response `200`:**
```json
{
  "uploadUrl": "https://r2.example.com/photos/user123/abc.jpg?X-Amz-Signature=...",
  "fileKey": "photos/user123/abc.jpg",
  "publicUrl": "https://r2.example.com/photos/user123/abc.jpg"
}
```

> **Upload flow:** `GET /upload-url` → PUT to `uploadUrl` with binary file → `POST /api/photos` to register → `POST /api/photos/:id/finalize` to strip EXIF

---

### 2.2 Register Photo (After Upload)
Register a photo in the database after you have uploaded it to storage.

```
POST /api/photos
```

**Auth Required:** ✅ Yes

**Request Body:**
```json
{
  "url": "https://r2.example.com/photos/user123/abc.jpg",
  "filename": "vacation.jpg",
  "mimeType": "image/jpeg",
  "size": 2048000,
  "width": 4032,
  "height": 3024,
  "source": "upload"
}
```

| Field      | Type   | Required | Description                         |
|------------|--------|----------|-------------------------------------|
| `url`      | string | ✅       | Public URL of the uploaded file     |
| `filename` | string | ❌       | Original filename                   |
| `mimeType` | string | ❌       | MIME type                           |
| `size`     | number | ❌       | File size in bytes                  |
| `width`    | number | ❌       | Image width in pixels               |
| `height`   | number | ❌       | Image height in pixels              |
| `source`   | string | ❌       | `"upload"` (default) or `"whatsapp"` |

**Success Response `201`:**
```json
{
  "id": "photo_abc123",
  "userId": "user_abc",
  "url": "https://r2.example.com/photos/...",
  "thumbnailUrl": null,
  "filename": "vacation.jpg",
  "mimeType": "image/jpeg",
  "size": 2048000,
  "width": 4032,
  "height": 3024,
  "source": "upload",
  "createdAt": "2025-01-01T00:00:00.000Z"
}
```

---

### 2.3 Finalize Photo (EXIF Strip + Thumbnail)
After registering, call this to strip GPS/EXIF data and generate a 400×400 thumbnail. Thumbnail URL is saved to the database.

```
POST /api/photos/:id/finalize
```

**Auth Required:** ✅ Yes

**URL Params:**
| Param | Description |
|-------|-------------|
| `id`  | Photo ID    |

**Request Body:** None

**Success Response `200`:** Returns updated photo object with `thumbnailUrl` filled in.
```json
{
  "id": "photo_abc123",
  "url": "https://r2.example.com/photos/...",
  "thumbnailUrl": "https://r2.example.com/thumbs/..._thumb.jpg",
  "width": 4032,
  "height": 3024,
  ...
}
```

**Error Responses:**
| Code | Reason |
|------|--------|
| `404` | Photo not found |
| `500` | Failed to process (storage not configured) |

---

### 2.4 List Photos
Returns all photos belonging to the current user.

```
GET /api/photos
```

**Auth Required:** ✅ Yes

**Success Response `200`:**
```json
[
  {
    "id": "photo_abc123",
    "userId": "user_abc",
    "url": "https://...",
    "thumbnailUrl": "https://...",
    "filename": "vacation.jpg",
    "mimeType": "image/jpeg",
    "size": 2048000,
    "width": 4032,
    "height": 3024,
    "source": "upload",
    "createdAt": "2025-01-01T00:00:00.000Z"
  }
]
```

---

### 2.5 Get Single Photo

```
GET /api/photos/:id
```

**Auth Required:** ✅ Yes

**Success Response `200`:** Single photo object (same shape as list item above)

**Error Responses:**
| Code | Reason |
|------|--------|
| `404` | Photo not found |

---

### 2.6 Delete Photo
Deletes photo from database and removes the file (+ thumbnail) from storage.

```
DELETE /api/photos/:id
```

**Auth Required:** ✅ Yes

**Success Response `200`:**
```json
{ "success": true }
```

**Error Responses:**
| Code | Reason |
|------|--------|
| `404` | Photo not found |

---

## 3. Books

### 3.1 List Templates
Returns available book templates. Use `templateId` values when creating books.

```
GET /api/books/templates/list
```

**Auth Required:** No

**Success Response `200`:**
```json
[
  {
    "id": "classic",
    "name": "Classic",
    "description": "Timeless single-photo-per-page design",
    "coverImage": "/templates/classic-cover.jpg",
    "defaultSpreads": 10,
    "pageSize": { "width": 1800, "height": 1200 },
    "layout": { "name": "single", "photoCount": 1 }
  },
  {
    "id": "collage",
    "name": "Collage",
    "description": "Multiple photos per page in grid layout",
    "coverImage": "/templates/collage-cover.jpg",
    "defaultSpreads": 10,
    "pageSize": { "width": 1800, "height": 1200 },
    "layout": { "name": "grid", "photoCount": 4 }
  },
  {
    "id": "scrapbook",
    "name": "Scrapbook",
    "description": "Decorative border with multiple photos",
    "coverImage": "/templates/scrapbook-cover.jpg",
    "defaultSpreads": 10,
    "pageSize": { "width": 1800, "height": 1200 },
    "layout": { "name": "scrapbook", "photoCount": 3 }
  }
]
```

---

### 3.2 Create Book

```
POST /api/books
```

**Auth Required:** ✅ Yes

**Request Body:**
```json
{
  "title": "Our Vacation 2025",
  "templateId": "classic"
}
```

| Field        | Type   | Required | Description                                   |
|--------------|--------|----------|-----------------------------------------------|
| `title`      | string | ❌       | Defaults to `"My Photo Book"`                 |
| `templateId` | string | ❌       | One of `classic`, `collage`, `scrapbook`. Defaults to `classic` |

**Success Response `201`:**
```json
{
  "id": "book_abc123",
  "userId": "user_abc",
  "title": "Our Vacation 2025",
  "templateId": "classic",
  "status": "draft",
  "shopifyProductId": null,
  "shopifyVariantId": null,
  "spreads": {
    "spreads": [
      {
        "id": "sp_xyz",
        "leftPage": 0,
        "rightPage": 1,
        "templateId": "classic",
        "backgroundColor": "#ffffff",
        "photoPlacements": [],
        "narrative": ""
      }
    ]
  },
  "metadata": {},
  "createdAt": "2025-01-01T00:00:00.000Z",
  "updatedAt": "2025-01-01T00:00:00.000Z"
}
```

---

### 3.3 List Books
Returns all books belonging to the current user.

```
GET /api/books
```

**Auth Required:** ✅ Yes

**Success Response `200`:** Array of book objects (same shape as above)

---

### 3.4 Get Single Book

```
GET /api/books/:id
```

**Auth Required:** ✅ Yes

**Success Response `200`:** Single book object

**Error Responses:**
| Code | Reason |
|------|--------|
| `404` | Book not found |

---

### 3.5 Update Book
Update any combination of book properties. Commonly used to:
- Save spread edits (drag-and-drop photo placements)
- Change book status
- Update title

```
PATCH /api/books/:id
```

**Auth Required:** ✅ Yes

**Request Body (all fields optional):**
```json
{
  "title": "Updated Title",
  "templateId": "collage",
  "status": "preview",
  "spreads": {
    "spreads": [
      {
        "id": "sp_xyz",
        "leftPage": 0,
        "rightPage": 1,
        "templateId": "classic",
        "backgroundColor": "#ffffff",
        "photoPlacements": [
          {
            "photoId": "photo_abc123",
            "x": 100,
            "y": 100,
            "width": 800,
            "height": 600,
            "rotation": 0,
            "zIndex": 1
          }
        ],
        "narrative": "Our first day at the beach"
      }
    ]
  },
  "metadata": {
    "coverPhotoId": "photo_abc123"
  }
}
```

| Field        | Type   | Allowed Values                        |
|--------------|--------|---------------------------------------|
| `title`      | string | Any string                            |
| `templateId` | string | `classic`, `collage`, `scrapbook`     |
| `status`     | string | `draft`, `preview`, `ordered`         |
| `spreads`    | object | `BookState` object (see schema below) |
| `metadata`   | object | Any JSON object                       |

> **Status transitions:** `draft` → `preview` → `ordered`  
> A book must be `preview` or `ordered` to be visible via flipbook / QR code.

**Success Response `200`:** Updated book object

**Error Responses:**
| Code | Reason |
|------|--------|
| `404` | Book not found |

---

### 3.6 Delete Book
Deletes the book and all its QR codes.

```
DELETE /api/books/:id
```

**Auth Required:** ✅ Yes

**Success Response `200`:**
```json
{ "success": true }
```

---

### 3.7 Get QR Codes for Book

```
GET /api/books/:id/qr-codes
```

**Auth Required:** ✅ Yes

**Success Response `200`:** Array of QR code objects (see QR Codes section)

---

## 4. QR Codes

### 4.1 Generate QR Codes for Book
Generates one QR code per page in the book. Each QR code, when scanned, redirects to the corresponding flipbook page.

```
POST /api/qr/generate
```

**Auth Required:** ✅ Yes

**Request Body:**
```json
{
  "bookId": "book_abc123"
}
```

**Success Response `200`:** Array of generated QR codes
```json
[
  {
    "id": "qr_abc",
    "url": "http://localhost:3000/api/qr/redirect/qr_abc",
    "dataUrl": "data:image/png;base64,iVBORw0KGgo...",
    "pageIndex": 0
  },
  {
    "id": "qr_def",
    "url": "http://localhost:3000/api/qr/redirect/qr_def",
    "dataUrl": "data:image/png;base64,...",
    "pageIndex": 1
  }
]
```

> **Note:** Calling this again regenerates all QR codes for the book (old ones are deleted).

**Error Responses:**
| Code | Reason |
|------|--------|
| `404` | Book not found |

---

### 4.2 List QR Codes for Book

```
GET /api/qr/:bookId
```

**Auth Required:** ✅ Yes

**Success Response `200`:**
```json
[
  {
    "id": "qr_abc",
    "bookId": "book_abc123",
    "pageIndex": 0,
    "url": "http://...",
    "imageData": "data:image/png;base64,...",
    "createdAt": "2025-01-01T00:00:00.000Z"
  }
]
```

---

### 4.3 QR Redirect (Public — No Auth)
This is the URL embedded in each QR code. When a physical QR is scanned, the user's camera app hits this URL, which redirects them to the correct flipbook page on the frontend.

```
GET /api/qr/redirect/:id
```

**Auth Required:** No (public)

**Response:** HTTP `302` redirect to:
```
{FRONTEND_URL}/flipbook/{bookId}?page={pageIndex}
```

**Error Responses:**
| Code | Reason |
|------|--------|
| `404` | QR code not found |

---

## 5. Flipbook (Public)

### 5.1 Get Flipbook Data
Returns full book data for rendering a digital flipbook. This endpoint is **public** — no auth required. Used by frontend when user scans a QR code or visits a shared link.

Only works for books with `status: "preview"` or `status: "ordered"`. Draft books return 403.

```
GET /api/flipbook/:bookId
```

**Auth Required:** No (public)

**Success Response `200`:**
```json
{
  "id": "book_abc123",
  "title": "Our Vacation 2025",
  "templateId": "classic",
  "status": "preview",
  "pageCount": 20,
  "spreads": [
    {
      "id": "sp_xyz",
      "leftPage": 0,
      "rightPage": 1,
      "templateId": "classic",
      "backgroundColor": "#ffffff",
      "photoPlacements": [
        {
          "photoId": "photo_abc123",
          "x": 100,
          "y": 100,
          "width": 800,
          "height": 600,
          "rotation": 0,
          "zIndex": 1
        }
      ],
      "narrative": "Our first day at the beach"
    }
  ],
  "photoUrls": {
    "photo_abc123": "https://r2.example.com/thumbs/..._thumb.jpg"
  },
  "qrCodes": [
    {
      "pageIndex": 0,
      "imageData": "data:image/png;base64,...",
      "url": "https://..."
    }
  ]
}
```

> **photoUrls** is a map of `{ photoId → thumbnailUrl }` for rendering images in placements.

**Error Responses:**
| Code | Reason |
|------|--------|
| `403` | Book is still in `draft` status |
| `404` | Book not found |

---

## 6. Orders

### 6.1 List Orders
Returns all orders for the current user, sorted by newest first.

```
GET /api/orders
```

**Auth Required:** ✅ Yes

**Success Response `200`:**
```json
[
  {
    "id": "order_abc",
    "userId": "user_abc",
    "bookId": "book_abc123",
    "shopifyOrderId": "gid://shopify/Order/123",
    "shopifyDraftOrderId": "gid://shopify/DraftOrder/456",
    "status": "pending",
    "totalAmount": 1799.00,
    "currency": "INR",
    "pdfUrl": null,
    "trackingNumber": null,
    "trackingUrl": null,
    "fulfillmentStatus": null,
    "createdAt": "2025-01-01T00:00:00.000Z",
    "updatedAt": "2025-01-01T00:00:00.000Z"
  }
]
```

**Order Status Values:**
| Status | Meaning |
|--------|---------|
| `pending` | Checkout initiated, not yet paid |
| `paid` | Payment confirmed via Shopify webhook |
| `fulfilled` | Book sent to print |
| `delivered` | Delivered to customer |
| `cancelled` | Order cancelled |

---

### 6.2 Get Single Order

```
GET /api/orders/:id
```

**Auth Required:** ✅ Yes

**Error Responses:**
| Code | Reason |
|------|--------|
| `404` | Order not found |

---

### 6.3 Get Order by Book ID

```
GET /api/orders/book/:bookId
```

**Auth Required:** ✅ Yes

**Error Responses:**
| Code | Reason |
|------|--------|
| `404` | No order found for this book |

---

## 7. Shopify / Checkout

### 7.1 Get Products (Public)
Lists available photo book products and variants. Returns live Shopify data if configured, or mock data otherwise.

```
GET /api/shopify/products
```

**Auth Required:** No

**Success Response `200`:**
```json
{
  "products": [
    {
      "id": "gid://shopify/Product/1",
      "title": "Photo Book",
      "handle": "photo-book",
      "description": "Create a custom photo book",
      "variants": [
        {
          "id": "gid://shopify/ProductVariant/1",
          "title": "10 Page Book",
          "price": "999.00",
          "currency": "INR",
          "sku": "PB-10",
          "selectedOptions": [{ "name": "Pages", "value": "10" }]
        },
        {
          "id": "gid://shopify/ProductVariant/2",
          "title": "20 Page Book",
          "price": "1799.00",
          "currency": "INR",
          "sku": "PB-20",
          "selectedOptions": [{ "name": "Pages", "value": "20" }]
        }
      ]
    }
  ]
}
```

---

### 7.2 Create Checkout (Draft Order)
Initiates a Shopify draft order and returns a checkout URL.

```
POST /api/shopify/checkout
```

**Auth Required:** ✅ Yes

**Request Body:**
```json
{
  "bookId": "book_abc123",
  "variantId": "gid://shopify/ProductVariant/2",
  "customerInfo": {
    "email": "user@example.com",
    "phone": "+919876543210"
  }
}
```

| Field          | Type   | Required | Description                  |
|----------------|--------|----------|------------------------------|
| `bookId`       | string | ✅       | The book being ordered       |
| `variantId`    | string | ✅       | Shopify product variant ID   |
| `customerInfo` | object | ❌       | Optional email/phone override |

**Success Response `200`:**
```json
{
  "checkoutUrl": "https://yourstore.myshopify.com/checkout/draft/456",
  "draftOrderId": "gid://shopify/DraftOrder/456"
}
```

**Error Responses:**
| Code | Reason |
|------|--------|
| `400` | Invalid variant ID |
| `404` | Book not found |

---

### 7.3 Quick Cart (Cart from Book)
Simpler checkout: creates a Shopify cart directly using the Storefront API and returns a checkout URL.

```
POST /api/shopify/cart/from-book/:bookId
```

**Auth Required:** ✅ Yes

**URL Params:**
| Param    | Description |
|----------|-------------|
| `bookId` | Book ID     |

**Request Body:**
```json
{
  "variantId": "gid://shopify/ProductVariant/2"
}
```

**Success Response `200`:**
```json
{
  "cartId": "gid://shopify/Cart/abc",
  "checkoutUrl": "https://yourstore.myshopify.com/cart/c/abc"
}
```

**Error Responses:**
| Code | Reason |
|------|--------|
| `400` | Book is still in `draft` status |
| `404` | Book not found |
| `503` | Shopify Storefront not configured |

---

### 7.4 Get Shopify Order Status

```
GET /api/shopify/order/:orderId
```

**Auth Required:** ✅ Yes

Returns the raw Shopify order object for a given Shopify order ID.

---

## 8. AI Features

### 8.1 Describe a Photo
Uses Claude Vision to analyze a photo and return a text description.

```
POST /api/ai/describe
```

**Auth Required:** ✅ Yes

**Request Body:**
```json
{
  "photoId": "photo_abc123"
}
```

**Success Response `200`:**
```json
{
  "description": "A sunny beach scene with families playing near turquoise water. The horizon shows clear skies with a few wispy clouds."
}
```

> Returns a fallback description if AI is not configured.

**Error Responses:**
| Code | Reason |
|------|--------|
| `404` | Photo not found |

---

### 8.2 Generate Page Narrative
Uses Claude to generate a short narrative/caption for a book spread based on the photos in it.

```
POST /api/ai/narrative
```

**Auth Required:** ✅ Yes

**Request Body:**
```json
{
  "bookId": "book_abc123",
  "spreadIndex": 0,
  "photoIds": ["photo_abc123", "photo_def456"]
}
```

| Field         | Type     | Required | Description                             |
|---------------|----------|----------|-----------------------------------------|
| `bookId`      | string   | ✅       | Book the spread belongs to              |
| `spreadIndex` | number   | ✅       | Zero-based index of the spread          |
| `photoIds`    | string[] | ❌       | Photos in the spread (for context)      |

**Success Response `200`:**
```json
{
  "narrative": "A golden afternoon by the sea, where laughter filled the salty air and memories were made to last a lifetime.",
  "title": "By the Shore"
}
```

**Error Responses:**
| Code | Reason |
|------|--------|
| `404` | Book not found |

---

## 9. Health Check

```
GET /api/health
```

**Auth Required:** No

**Success Response `200`:**
```json
{
  "status": "ok",
  "timestamp": "2025-01-01T12:00:00.000Z",
  "checks": {
    "database": "ok"
  }
}
```

**Degraded Response `503`:**
```json
{
  "status": "degraded",
  "timestamp": "2025-01-01T12:00:00.000Z",
  "checks": {
    "database": "error"
  }
}
```

---

## 10. Database Schema

### Table: `users`

| Column               | Type        | Constraints             | Description                        |
|----------------------|-------------|-------------------------|------------------------------------|
| `id`                 | text        | PK                      | nanoid                             |
| `phone`              | text        | UNIQUE, NOT NULL        | E.164 format                       |
| `email`              | text        | NULLABLE                | Email address                      |
| `name`               | text        | NULLABLE                | Display name                       |
| `google_id`          | text        | UNIQUE, NULLABLE        | Google OAuth `sub` field           |
| `shopify_customer_id`| text        | NULLABLE                | Shopify GID                        |
| `created_at`         | timestamp   | NOT NULL, DEFAULT NOW() |                                    |
| `updated_at`         | timestamp   | NOT NULL, DEFAULT NOW() |                                    |

---

### Table: `sessions`

| Column       | Type      | Constraints              | Description              |
|--------------|-----------|--------------------------|--------------------------|
| `id`         | text      | PK                       | nanoid (= JWT sessionId) |
| `user_id`    | text      | FK → users.id, CASCADE   |                          |
| `expires_at` | timestamp | NOT NULL                 | 7 days from creation     |
| `created_at` | timestamp | NOT NULL, DEFAULT NOW()  |                          |

---

### Table: `otps`

| Column       | Type      | Constraints             | Description                  |
|--------------|-----------|-------------------------|------------------------------|
| `id`         | text      | PK                      | nanoid                       |
| `phone`      | text      | NOT NULL                | E.164 phone number           |
| `code`       | text      | NOT NULL                | 6-digit OTP                  |
| `expires_at` | timestamp | NOT NULL                | 10 minutes from creation     |
| `verified`   | boolean   | DEFAULT false           |                              |
| `attempts`   | integer   | DEFAULT 0               | Failed verification attempts |
| `created_at` | timestamp | NOT NULL, DEFAULT NOW() |                              |

---

### Table: `magic_link_tokens`

| Column        | Type      | Constraints             | Description                    |
|---------------|-----------|-------------------------|--------------------------------|
| `id`          | text      | PK                      | JWT `jti` claim                |
| `email`       | text      | NOT NULL                |                                |
| `token_hash`  | text      | NOT NULL                | SHA-256 of the signed JWT      |
| `expires_at`  | timestamp | NOT NULL                | 15 minutes from creation       |
| `consumed_at` | timestamp | NULLABLE                | Set when link is clicked       |
| `created_at`  | timestamp | NOT NULL, DEFAULT NOW() |                                |

---

### Table: `photos`

| Column               | Type      | Constraints             | Description                       |
|----------------------|-----------|-------------------------|-----------------------------------|
| `id`                 | text      | PK                      | nanoid                            |
| `user_id`            | text      | FK → users.id, CASCADE  |                                   |
| `url`                | text      | NOT NULL                | Full URL to original file in S3/R2 |
| `thumbnail_url`      | text      | NULLABLE                | URL to 400×400 JPEG thumbnail     |
| `filename`           | text      | NULLABLE                | Original filename                 |
| `mime_type`          | text      | NULLABLE                | e.g. `image/jpeg`                 |
| `size`               | integer   | NULLABLE                | File size in bytes                |
| `width`              | integer   | NULLABLE                | Pixels                            |
| `height`             | integer   | NULLABLE                | Pixels                            |
| `source`             | text      | DEFAULT `'upload'`      | `upload` or `whatsapp`            |
| `whatsapp_message_id`| text      | NULLABLE                |                                   |
| `created_at`         | timestamp | NOT NULL, DEFAULT NOW() |                                   |

---

### Table: `books`

| Column              | Type      | Constraints             | Description                          |
|---------------------|-----------|-------------------------|--------------------------------------|
| `id`                | text      | PK                      | nanoid                               |
| `user_id`           | text      | FK → users.id, CASCADE  |                                      |
| `title`             | text      | DEFAULT `'My Photo Book'` |                                    |
| `template_id`       | text      | NULLABLE                | `classic`, `collage`, `scrapbook`    |
| `shopify_product_id`| text      | NULLABLE                |                                      |
| `shopify_variant_id`| text      | NULLABLE                |                                      |
| `status`            | text      | DEFAULT `'draft'`       | `draft`, `preview`, `ordered`        |
| `spreads`           | jsonb     | DEFAULT `{}`            | `BookState` JSON object (see below)  |
| `metadata`          | jsonb     | DEFAULT `{}`            | Arbitrary JSON                       |
| `created_at`        | timestamp | NOT NULL, DEFAULT NOW() |                                      |
| `updated_at`        | timestamp | NOT NULL, DEFAULT NOW() |                                      |

---

### Table: `qr_codes`

| Column       | Type      | Constraints              | Description                 |
|--------------|-----------|--------------------------|-----------------------------|
| `id`         | text      | PK                       | nanoid (used in QR URL)     |
| `book_id`    | text      | FK → books.id, CASCADE   |                             |
| `page_index` | integer   | NOT NULL                 | Zero-based page number      |
| `url`        | text      | NOT NULL                 | Full QR redirect URL        |
| `image_data` | text      | NULLABLE                 | Base64 PNG of QR code image |
| `created_at` | timestamp | NOT NULL, DEFAULT NOW()  |                             |

---

### Table: `orders`

| Column                  | Type      | Constraints              | Description                              |
|-------------------------|-----------|--------------------------|------------------------------------------|
| `id`                    | text      | PK                       | nanoid                                   |
| `user_id`               | text      | FK → users.id, CASCADE   |                                          |
| `book_id`               | text      | FK → books.id, CASCADE   |                                          |
| `shopify_order_id`      | text      | NULLABLE                 | Populated after payment webhook          |
| `shopify_draft_order_id`| text      | NULLABLE                 | Set on checkout initiation               |
| `status`                | text      | DEFAULT `'pending'`      | `pending`,`paid`,`fulfilled`,`delivered`,`cancelled` |
| `total_amount`          | real      | NULLABLE                 | In `currency` units                      |
| `currency`              | text      | DEFAULT `'INR'`          |                                          |
| `pdf_url`               | text      | NULLABLE                 | Print-ready PDF (when generated)         |
| `tracking_number`       | text      | NULLABLE                 |                                          |
| `tracking_url`          | text      | NULLABLE                 |                                          |
| `fulfillment_status`    | text      | NULLABLE                 | From Shopify fulfillment API             |
| `created_at`            | timestamp | NOT NULL, DEFAULT NOW()  |                                          |
| `updated_at`            | timestamp | NOT NULL, DEFAULT NOW()  |                                          |

---

## 11. Data Types Reference

### BookState (spreads field)
```typescript
interface BookState {
  spreads: Spread[]
}

interface Spread {
  id: string              // nanoid(8)
  leftPage: number        // 0, 2, 4, ... (even)
  rightPage: number       // 1, 3, 5, ... (odd)
  templateId: string      // "classic" | "collage" | "scrapbook"
  backgroundColor: string // hex color e.g. "#ffffff"
  photoPlacements: PhotoPlacement[]
  narrative: string       // AI-generated or user-written caption
}

interface PhotoPlacement {
  photoId: string   // references photos.id
  x: number         // pixels from left (0 to pageWidth)
  y: number         // pixels from top (0 to pageHeight)
  width: number     // pixels
  height: number    // pixels
  rotation: number  // degrees, e.g. 0, 15, -5
  zIndex: number    // layer order (higher = on top)
}
```

### Page Size per Template
| Template   | Width  | Height |
|------------|--------|--------|
| `classic`  | 1800px | 1200px |
| `collage`  | 1800px | 1200px |
| `scrapbook`| 1800px | 1200px |

### Book Status Lifecycle
```
draft ──→ preview ──→ ordered
           ↑                ↓
           └──── (via PATCH) └──→ cancelled (via webhook)
```
- `draft`: Only visible to owner, cannot be viewed via QR/flipbook
- `preview`: Visible publicly via flipbook, QR codes work
- `ordered`: Payment completed, book sent to print

---

## 12. Error Format

All errors follow this format:
```json
{
  "error": "Human-readable error message"
}
```

### Common HTTP Status Codes
| Code  | Meaning |
|-------|---------|
| `200` | Success |
| `201` | Created |
| `302` | Redirect (QR redirect endpoint) |
| `400` | Bad request / validation error |
| `401` | Missing or invalid auth token |
| `403` | Forbidden (e.g. draft book accessed publicly) |
| `404` | Resource not found |
| `500` | Internal server error |
| `503` | External service not configured |

---

## 13. Auth Flow Diagrams

### Phone OTP Flow
```
Frontend                    Backend                  MSG91
   │                           │                       │
   │── POST /auth/send-otp ───→│                       │
   │                           │── Send OTP SMS ──────→│
   │                           │←── OK ────────────────│
   │←── { success: true } ─────│                       │
   │                           │                       │
   │  [User reads SMS / console]                        │
   │                           │                       │
   │── POST /auth/verify ──────│                       │
   │←── { token, user } ───────│                       │
   │                           │                       │
   │  [Store token in localStorage]                     │
   │                           │                       │
   │── GET /auth/me ───────────│  (Authorization: Bearer token)
   │←── { user } ──────────────│
```

### Magic Link (Email) Flow
```
Frontend                    Backend                  Email
   │                           │                       │
   │── POST /auth/email/send ──│                       │
   │                           │── Send magic link ───→│
   │←── { success: true } ─────│                       │
   │                           │                       │
   │  [User clicks email link → lands on /auth/email?token=...]
   │                           │                       │
   │── GET /auth/email/verify?token=... ───────────────│
   │←── { token, user } ───────│
```

### Photo Upload Flow
```
Frontend                    Backend                   R2/S3
   │                           │                        │
   │── POST /photos/upload-url │                        │
   │←── { uploadUrl, fileKey } │                        │
   │                           │                        │
   │── PUT uploadUrl (binary) ─────────────────────────→│
   │←── 200 OK ────────────────────────────────────────│
   │                           │                        │
   │── POST /photos ───────────│  (register in DB)      │
   │←── { id, url, ... } ──────│                        │
   │                           │                        │
   │── POST /photos/:id/finalize ──────────────────────→│ (download → process → re-upload)
   │←── { thumbnailUrl, ... } ─│
```

### Book to Order Flow
```
Frontend                    Backend                Shopify
   │                           │                      │
   │── POST /books ────────────│                      │
   │←── { id: "book_abc" } ────│                      │
   │                           │                      │
   │  [User edits spreads, adds photos]                │
   │                           │                      │
   │── PATCH /books/:id ───────│  (save spreads)      │
   │── PATCH /books/:id ───────│  (status: "preview") │
   │                           │                      │
   │── GET /shopify/products ──│                      │
   │←── { products, variants } │                      │
   │                           │                      │
   │── POST /shopify/cart/from-book/:id ──────────────│
   │←── { checkoutUrl } ───────│                      │
   │                           │                      │
   │  [Redirect user to checkoutUrl]                   │
   │                           │                      │
   │                     [Shopify webhook fires]       │
   │                           │←── orders/paid ───────│
   │                           │  (update order status)│
```

---

## Quick Reference Card

### Endpoints That Don't Need Auth
| Method | Path | Purpose |
|--------|------|---------|
| GET    | `/api/health` | Server health check |
| POST   | `/api/auth/send-otp` | Send OTP to phone |
| POST   | `/api/auth/verify` | Verify OTP → get token |
| POST   | `/api/auth/email/send` | Send magic link |
| GET    | `/api/auth/email/verify` | Verify magic link |
| POST   | `/api/auth/google` | Google sign-in |
| GET    | `/api/books/templates/list` | List templates |
| GET    | `/api/qr/redirect/:id` | QR scan redirect |
| GET    | `/api/flipbook/:bookId` | Public flipbook view |
| GET    | `/api/shopify/products` | List products |

### Endpoints That Require Auth
| Method | Path | Purpose |
|--------|------|---------|
| GET    | `/api/auth/me` | Current user |
| POST   | `/api/auth/refresh` | Refresh JWT |
| POST   | `/api/auth/logout` | Logout |
| GET    | `/api/photos` | List photos |
| POST   | `/api/photos/upload-url` | Get S3 upload URL |
| POST   | `/api/photos` | Register photo |
| POST   | `/api/photos/:id/finalize` | Strip EXIF + make thumbnail |
| GET    | `/api/photos/:id` | Get single photo |
| DELETE | `/api/photos/:id` | Delete photo |
| GET    | `/api/books` | List books |
| POST   | `/api/books` | Create book |
| GET    | `/api/books/:id` | Get single book |
| PATCH  | `/api/books/:id` | Update book / save spreads |
| DELETE | `/api/books/:id` | Delete book |
| GET    | `/api/books/:id/qr-codes` | Book's QR codes |
| POST   | `/api/qr/generate` | Generate QR codes |
| GET    | `/api/qr/:bookId` | List QR codes |
| GET    | `/api/orders` | List orders |
| GET    | `/api/orders/:id` | Single order |
| GET    | `/api/orders/book/:bookId` | Order by book |
| POST   | `/api/shopify/checkout` | Create draft order |
| POST   | `/api/shopify/cart/from-book/:bookId` | Quick cart |
| GET    | `/api/shopify/order/:orderId` | Shopify order detail |
| POST   | `/api/ai/describe` | AI photo description |
| POST   | `/api/ai/narrative` | AI page narrative |
