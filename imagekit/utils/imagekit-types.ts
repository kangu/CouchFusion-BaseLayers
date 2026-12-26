export interface ImageKitUploadResult {
  fileId: string
  name: string
  url: string
  thumbnailUrl?: string
  filePath: string
  size: number
  fileType?: string
  width?: number
  height?: number
}

export interface ImageKitTransformations {
  width?: number
  w?: number
  height?: number
  h?: number
  quality?: number
  q?: number
  format?: string
  f?: string
  crop?: string
  c?: string
  focus?: string
  fo?: string
  blur?: number
  bl?: number
  radius?: number | string
  r?: number | string
  border?: string
  b?: string
  rotation?: number
  rt?: number
  background?: string
  bg?: string
  dpr?: number | string
  progressive?: boolean | string
  pr?: boolean | string
  lossless?: boolean | string
  lo?: boolean | string
}

export interface ImageKitListOptions {
  skip?: number
  limit?: number
  searchQuery?: string
  path?: string
  tags?: string[]
  sort?: string
}

export interface ImageKitAuthenticationParameters {
  signature: string
  expire: number
  token: string
}

export interface ImageKitFile {
  fileId?: string
  filePath?: string
  name?: string
  url?: string
  thumbnailUrl?: string
  createdAt?: string
  tags?: string[]
  [key: string]: unknown
}

export interface ImageKitFileListResult {
  files: ImageKitFile[]
  total: number
}

export type ImageKitServiceResponse<T> =
  | { success: true; data: T }
  | { success: false; error: string }
