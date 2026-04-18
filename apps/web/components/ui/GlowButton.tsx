'use client'

import { motion } from 'framer-motion'
import type { HTMLMotionProps } from 'framer-motion'
import { cn } from '@/lib/utils'

export function GlowButton({
  children,
  className,
  ...props
}: HTMLMotionProps<'button'>) {
  return (
    <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} className={cn('btn-gradient', className)} {...props}>
      {children}
    </motion.button>
  )
}
