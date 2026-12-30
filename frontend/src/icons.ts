import {
  Activity, ArrowDown, BookOpen, ChevronRight, CircleCheck, CircleX, Download, File, FilePlus, Folder, FolderPlus,
  FolderSymlink, Gauge, Languages, LogOut, Moon, Pause, Pencil, Play, RotateCw, ScrollText, Settings, Square,
  SquareTerminal, Sun, Trash2, TriangleAlert, Upload, Boxes, Bot, Plug, Plus, Search, Copy, X, Power, createElement,
} from 'lucide'
import { Html } from './dom'

const icons = {
  overview: Gauge, console: SquareTerminal, files: Folder, logs: ScrollText, services: Boxes, activity: Activity,
  guide: BookOpen, settings: Settings, logout: LogOut, sun: Sun, moon: Moon, language: Languages, folder: Folder,
  file: File, link: FolderSymlink, newFile: FilePlus, newFolder: FolderPlus, upload: Upload, download: Download,
  rename: Pencil, trash: Trash2, chevron: ChevronRight, play: Play, stop: Square, restart: RotateCw, pause: Pause,
  ok: CircleCheck, bad: CircleX, warn: TriangleAlert, down: ArrowDown,
  agents: Bot, connections: Plug, plus: Plus, search: Search, copy: Copy, close: X, power: Power,
}
export type Icon = keyof typeof icons
export const icon = (name: Icon) =>
  new Html(createElement(icons[name], { width: 18, height: 18, 'stroke-width': 1.75, 'aria-hidden': 'true' }).outerHTML)
