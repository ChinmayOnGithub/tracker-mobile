import { describe, expect, it } from 'bun:test'
import fs from 'node:fs'
import path from 'node:path'

const MOBILE_ROOT = path.resolve(import.meta.dir, '../..')

function collectSourceFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full))
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      results.push(full)
    }
  }
  return results
}

function importsStaticColorsFromTokens(source: string): boolean {
  const importRegex = /import\s+(?!type\s)\{([^}]*)\}\s+from\s+['"]@\/theme\/tokens['"]/g
  let match: RegExpExecArray | null
  while ((match = importRegex.exec(source)) !== null) {
    const specifiers = match[1].split(',').map((part) => part.trim())
    for (const spec of specifiers) {
      if (!spec || spec.startsWith('type ')) continue
      const importedName = spec.split(/\s+as\s+/)[0].trim()
      if (importedName === 'colors') return true
    }
  }
  return false
}

describe('Theme Architecture Guardrails', () => {
  it('bans static `colors` imports across all screens and UI components', () => {
    const scanDirs = ['src/components', 'src/features', 'app']
    const offenders: string[] = []

    for (const relDir of scanDirs) {
      const absDir = path.join(MOBILE_ROOT, relDir)
      for (const file of collectSourceFiles(absDir)) {
        const content = fs.readFileSync(file, 'utf8')
        if (importsStaticColorsFromTokens(content)) {
          offenders.push(path.relative(MOBILE_ROOT, file))
        }
      }
    }

    expect(offenders).toEqual([])
  })
})
