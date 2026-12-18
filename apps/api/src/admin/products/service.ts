import { randomBytes } from 'node:crypto'
import { Prisma, type PrismaClient } from '@prisma/client'
import { authorizeAdmin, withAdminSnapshot } from '../authorization.js'
import { recordProductActivity } from './activity.js'
import { checked, detailInclude, listProducts } from './repository.js'
import { ensurePublishable } from './policy.js'
import { ProductError } from './errors.js'
export { ProductError } from './errors.js'
import type {
  CreateProduct,
  EditProduct,
  CreateVariant,
  EditVariant,
  ListQuery,
  ManageImages,
} from './validation.js'
type Session = { id: string; customerId: string }
type Tx = Prisma.TransactionClient
function slug(name: string) {
  const base =
    name
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60)
      .replace(/-$/, '') || 'product'
  return `${base}-${randomBytes(6).toString('hex')}`
}
export async function write<T>(
  db: PrismaClient,
  session: Session,
  fn: (tx: Tx) => Promise<T>,
) {
  try {
    return await db.$transaction(async (tx) => {
      const status = await authorizeAdmin(tx, session)
      if (status !== 200)
        throw new ProductError(
          status,
          status === 401 ? 'Please sign in.' : 'Forbidden',
        )
      return fn(tx)
    })
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ['P2002', 'P2003'].includes(error.code)
    )
      throw new ProductError(
        409,
        'A unique value or referenced record conflicts with this request.',
      )
    throw error
  }
}
export async function list(db: PrismaClient, session: Session, q: ListQuery) {
  return withAdminSnapshot(db, session, (tx) => listProducts(tx, q))
}
export async function metadata(db: PrismaClient, session: Session) {
  return withAdminSnapshot(db, session, async (tx) => {
    const categories = await tx.category.findMany({
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    })
    const productTypes = await tx.productType.findMany({
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    })
    const colors = await tx.color.findMany({
      select: { id: true, name: true, hex: true },
      orderBy: { name: 'asc' },
    })
    const sizes = await tx.size.findMany({
      select: { id: true, name: true, code: true },
      orderBy: [{ displayOrder: 'asc' }, { id: 'asc' }],
    })
    return { data: { categories, productTypes, colors, sizes } }
  })
}
export async function detail(db: PrismaClient, session: Session, id: string) {
  return withAdminSnapshot(db, session, async (tx) => ({
    data: await tx.product.findUnique({
      where: { id },
      include: detailInclude,
    }),
  }))
}
export async function create(
  db: PrismaClient,
  session: Session,
  input: CreateProduct,
) {
  return write(db, session, async (tx) => {
    const fields = input
    const product = await tx.product.create({
      data: {
        ...fields,
        slug: slug(input.name),
        status: 'DRAFT',
      },
      include: detailInclude,
    })
    await recordProductActivity(tx, {
      actorId: session.customerId,
      action: 'PRODUCT_CREATED',
      resourceType: 'PRODUCT',
      resourceId: product.id,
    })
    return product
  })
}
export async function edit(
  db: PrismaClient,
  session: Session,
  id: string,
  input: EditProduct,
) {
  return write(db, session, async (tx) => {
    await checked(tx, id, input.version, input.categoryId)
    const { version: _version, ...fields } = input
    void _version
    const product = await tx.product.update({
      where: { id },
      data: fields,
      include: detailInclude,
    })
    if (product.status === 'ACTIVE') ensurePublishable(product)
    await recordProductActivity(tx, {
      actorId: session.customerId,
      action: 'PRODUCT_UPDATED',
      resourceType: 'PRODUCT',
      resourceId: id,
    })
    return product
  })
}
export async function changeStatus(
  db: PrismaClient,
  session: Session,
  id: string,
  version: number,
  action: 'publish' | 'archive' | 'restore',
) {
  return write(db, session, async (tx) => {
    const product = await checked(tx, id, version)
    if (
      (action === 'publish' && product.status !== 'DRAFT') ||
      (action === 'archive' && product.status === 'ARCHIVED') ||
      (action === 'restore' && product.status !== 'ARCHIVED')
    )
      throw new ProductError(409, 'Invalid product transition.')
    if (action === 'publish') ensurePublishable(product)
    const result = await tx.product.update({
      where: { id },
      data: {
        status:
          action === 'publish'
            ? 'ACTIVE'
            : action === 'archive'
              ? 'ARCHIVED'
              : 'DRAFT',
        ...(action === 'publish'
          ? { publishedAt: product.publishedAt ?? new Date() }
          : {}),
      },
      include: detailInclude,
    })
    await recordProductActivity(tx, {
      actorId: session.customerId,
      action:
        action === 'publish'
          ? 'PRODUCT_PUBLISHED'
          : action === 'archive'
            ? 'PRODUCT_ARCHIVED'
            : 'PRODUCT_RESTORED',
      resourceType: 'PRODUCT',
      resourceId: id,
    })
    return result
  })
}
export async function addVariant(
  db: PrismaClient,
  session: Session,
  id: string,
  input: CreateVariant,
) {
  return write(db, session, async (tx) => {
    const product = await checked(tx, id, input.productVersion)
    const { productVersion: _version, ...data } = input
    void _version
    const variant = await tx.productVariant.create({
      data: { ...data, productId: id, inventory: { create: { quantity: 0 } } },
      include: { inventory: true, color: true, size: true },
    })
    if (product.status === 'ACTIVE')
      ensurePublishable({
        ...product,
        variants: [...product.variants, variant],
      })
    await tx.product.update({
      where: { id },
      data: { version: { increment: 1 } },
    })
    await recordProductActivity(tx, {
      actorId: session.customerId,
      action: 'VARIANT_CREATED',
      resourceType: 'VARIANT',
      resourceId: variant.id,
    })
    return variant
  })
}
export async function editVariant(
  db: PrismaClient,
  session: Session,
  id: string,
  variantId: string,
  input: EditVariant,
) {
  return write(db, session, async (tx) => {
    const product = await checked(tx, id, input.productVersion)
    const existing = product.variants.find(
      (variant) => variant.id === variantId,
    )
    if (!existing) throw new ProductError(404, 'Variant not found')
    if (existing.version !== input.version)
      throw new ProductError(409, 'Variant changed. Refresh and retry.')
    const {
      productVersion: _productVersion,
      version: _version,
      ...data
    } = input
    void _productVersion
    void _version
    const changed = await tx.productVariant.updateMany({
      where: { id: variantId, productId: id, version: input.version },
      data,
    })
    if (changed.count !== 1)
      throw new ProductError(409, 'Variant changed. Refresh and retry.')
    const variant = await tx.productVariant.findUniqueOrThrow({
      where: { id: variantId },
      include: { inventory: true, color: true, size: true },
    })
    const variants = product.variants.map((v) =>
      v.id === variantId ? variant : v,
    )
    const colors = new Set(variants.map((v) => v.colorId))
    if (
      product.images.some(
        (image) => image.colorId && !colors.has(image.colorId),
      )
    )
      throw new ProductError(
        422,
        'Product images require an associated variant color.',
      )
    if (product.status === 'ACTIVE') ensurePublishable({ ...product, variants })
    await tx.product.update({
      where: { id },
      data: { version: { increment: 1 } },
    })
    await recordProductActivity(tx, {
      actorId: session.customerId,
      action: 'VARIANT_UPDATED',
      resourceType: 'VARIANT',
      resourceId: variantId,
    })
    return variant
  })
}

export async function manageProductImages(
  db: PrismaClient,
  session: Session,
  id: string,
  input: ManageImages,
) {
  return write(db, session, async (tx) => {
    const current = await checked(tx, id, input.version)
    const allowed = new Set(current.images.map((image) => image.id))
    const colors = new Set(current.variants.map((variant) => variant.colorId))
    if (
      input.images.some(
        (image) =>
          !allowed.has(image.id) ||
          (image.colorId !== null && !colors.has(image.colorId)),
      )
    )
      throw new ProductError(400, 'Invalid image or product color.')
    const keep = input.images.map((image) => image.id)
    await tx.productImage.deleteMany({
      where: { productId: id, id: { notIn: keep } },
    })
    for (const [displayOrder, image] of input.images.entries())
      await tx.productImage.update({
        where: { id: image.id },
        data: { alt: image.alt, colorId: image.colorId, displayOrder },
      })
    const product = await tx.product.update({
      where: { id },
      data: { version: { increment: 1 } },
      include: detailInclude,
    })
    if (product.status === 'ACTIVE') ensurePublishable(product)
    await recordProductActivity(tx, {
      actorId: session.customerId,
      action: 'PRODUCT_UPDATED',
      resourceType: 'PRODUCT',
      resourceId: id,
    })
    return product
  })
}
