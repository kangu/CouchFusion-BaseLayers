import { extname } from 'node:path'

/**
 * Content-based checks for local media uploads. Extensions are supplied by the
 * caller; these helpers verify that the file bytes actually match the format
 * the extension claims, so disguised uploads (for example HTML renamed to
 * `.png`) are rejected before being written to a public directory.
 */

export type ImageSignatureFormat = 'png' | 'jpeg' | 'gif' | 'webp' | 'avif' | 'bmp'

const startsWith = (data: Buffer, signature: number[], offset = 0) => {
    if (data.length < offset + signature.length) {
        return false
    }
    return signature.every((byte, index) => data[offset + index] === byte)
}

const ascii = (data: Buffer, start: number, end: number) => data.toString('latin1', start, end)

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

const getIsoMediaBrands = (data: Buffer): string[] | null => {
    if (data.length < 16 || ascii(data, 4, 8) !== 'ftyp') {
        return null
    }
    const boxSize = data.readUInt32BE(0)
    if (boxSize < 16 || boxSize > data.length) {
        return null
    }
    const brands = [ascii(data, 8, 12)]
    for (let offset = 16; offset + 4 <= boxSize; offset += 4) {
        brands.push(ascii(data, offset, offset + 4))
    }
    return brands
}

export const detectImageSignature = (data: Buffer): ImageSignatureFormat | null => {
    if (startsWith(data, PNG_SIGNATURE)) {
        return 'png'
    }
    if (startsWith(data, [0xff, 0xd8, 0xff])) {
        return 'jpeg'
    }
    if (data.length >= 6) {
        const gifVersion = ascii(data, 0, 6)
        if (gifVersion === 'GIF87a' || gifVersion === 'GIF89a') {
            return 'gif'
        }
    }
    if (
        data.length >= 12 &&
        ascii(data, 0, 4) === 'RIFF' &&
        ascii(data, 8, 12) === 'WEBP'
    ) {
        return 'webp'
    }
    if (startsWith(data, [0x42, 0x4d])) {
        return 'bmp'
    }
    const brands = getIsoMediaBrands(data)
    if (brands && brands.some((brand) => brand === 'avif' || brand === 'avis')) {
        return 'avif'
    }
    return null
}

const IMAGE_FORMATS_BY_EXTENSION: Record<string, ImageSignatureFormat> = {
    '.png': 'png',
    '.jpg': 'jpeg',
    '.jpeg': 'jpeg',
    '.gif': 'gif',
    '.webp': 'webp',
    '.avif': 'avif',
    '.bmp': 'bmp'
}

/** True when the file bytes match the format implied by the image extension. */
export const imageSignatureMatchesExtension = (fileName: string, data: Buffer): boolean => {
    const expected = IMAGE_FORMATS_BY_EXTENSION[extname(fileName).toLowerCase()]
    if (!expected) {
        return false
    }
    return detectImageSignature(data) === expected
}

const MP4_BRANDS = new Set([
    'isom',
    'iso2',
    'iso3',
    'iso4',
    'iso5',
    'iso6',
    'mp41',
    'mp42',
    'avc1',
    'M4V ',
    'M4VH',
    'M4VP',
    'dash',
    'msdh',
    'msix',
    'mmp4',
    'f4v ',
    '3gp4',
    '3gp5',
    '3gp6',
    '3g2a',
    'mp71',
    'mp4v'
])

const EBML_SIGNATURE = [0x1a, 0x45, 0xdf, 0xa3]

/** True when the file bytes match the format implied by the video extension. */
export const videoSignatureMatchesExtension = (fileName: string, data: Buffer): boolean => {
    const extension = extname(fileName).toLowerCase()

    if (extension === '.webm') {
        if (!startsWith(data, EBML_SIGNATURE)) {
            return false
        }
        return ascii(data, 0, Math.min(data.length, 128)).includes('webm')
    }

    if (extension !== '.mp4' && extension !== '.m4v' && extension !== '.mov') {
        return false
    }

    const brands = getIsoMediaBrands(data)
    if (!brands) {
        return false
    }
    if (extension === '.mov') {
        return brands.includes('qt  ')
    }
    if (brands.includes('qt  ')) {
        return false
    }
    return brands.some((brand) => MP4_BRANDS.has(brand))
}
