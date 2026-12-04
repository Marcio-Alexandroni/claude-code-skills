// Lists what build.mjs will pick up, straight from the SKILL.md frontmatter.
import { extract } from './lib.mjs';

const skills = extract();
const auto = skills.filter(s => !s.manual).length;
console.log(`${skills.length} skills · ${auto} automáticas · ${skills.length - auto} manuais`);
for (const s of skills) console.log(s.group.padEnd(16), s.manual ? 'M' : 'A', s.command, s.argumentHint ? `[${s.argumentHint}]` : '');
