import { applyGroupOrder } from './reorder.js';

// Lines are stored bilingually as { cn, en }; either one may be empty.
const CHINESE = /[一-鿿]/;

// Typed into the composer as one string: Chinese goes to cn, anything else to en.
export function splitByLanguage(input) {
  return CHINESE.test(input) ? { cn: input, en: '' } : { cn: '', en: input };
}

// Translate only fills the missing language; once both exist, changing the wording is refining's job.
// Returns the language to write ('cn' | 'en'), or null when there is nothing to translate.
export function translationTarget(line) {
  const hasCn = Boolean(line.cn && line.cn.trim());
  const hasEn = Boolean(line.en && line.en.trim());
  if (hasCn && !hasEn) return 'en';
  if (hasEn && !hasCn) return 'cn';
  return null;
}

// After a restore the server sends the scene's lines in their new order (one more than before). They take the place
// of the scene's old lines in the flat list; where other scenes' lines sit around them does not matter to the page.
export function replaceSceneLines(lines, sceneId, sceneLines) {
  const first = lines.findIndex((l) => l.sceneId === sceneId);
  const others = lines.filter((l) => l.sceneId !== sceneId);
  const at = first === -1 ? others.length : lines.slice(0, first).filter((l) => l.sceneId !== sceneId).length;
  return [...others.slice(0, at), ...sceneLines, ...others.slice(at)];
}

// Same rule as the server: the scene's lines swap places among themselves, other scenes' lines stay put.
export function applyLineOrder(lines, sceneId, ids) {
  return applyGroupOrder(lines, (l) => l.sceneId === sceneId, ids);
}
