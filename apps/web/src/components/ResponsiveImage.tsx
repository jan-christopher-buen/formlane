import {
  useLayoutEffect,
  useState,
  type ImgHTMLAttributes,
  type ReactNode,
} from 'react'
import { imageDerivative, isUploadedImage } from '../imageSources'

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'onError'> & {
  path: string
  fallback: ReactNode
}
export function ResponsiveImage({
  path,
  fallback,
  width,
  height,
  ...props
}: Props) {
  const [node, setNode] = useState<HTMLImageElement | null>(null)
  const [box, setBox] = useState({ width: 0, height: 0, density: 1 })
  const [failedPath, setFailedPath] = useState<string | null>(null)
  const isUploaded = isUploadedImage(path)
  useLayoutEffect(() => {
    if (!node || !isUploaded) return
    const measure = () => {
      const rect = node.getBoundingClientRect()
      const density = window.devicePixelRatio || 1
      setBox((previous) =>
        previous.width === rect.width &&
        previous.height === rect.height &&
        previous.density === density
          ? previous
          : { width: rect.width, height: rect.height, density },
      )
    }
    measure()
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(node)
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [node, isUploaded])
  if (failedPath === path) return fallback
  return (
    <img
      {...props}
      ref={setNode}
      src={
        isUploaded
          ? imageDerivative(path, box.width, box.height, box.density)
          : path
      }
      width={isUploaded ? undefined : width}
      height={isUploaded ? undefined : height}
      onError={() => setFailedPath(path)}
    />
  )
}
