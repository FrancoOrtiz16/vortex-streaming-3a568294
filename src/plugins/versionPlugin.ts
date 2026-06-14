import fs from 'fs'
import path from 'path'
import type { Plugin } from 'vite'

export function versionPlugin(): Plugin {
  return {
    name: 'version-plugin',
    buildStart() {
      const version = {
        version: Date.now().toString(),
        buildTime: new Date().toISOString()
      }
      const outPath = path.resolve(__dirname, '../../public/version.json')
      fs.writeFileSync(outPath, JSON.stringify(version, null, 2))
    }
  }
}
