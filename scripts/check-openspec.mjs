import { readdirSync, readFileSync } from 'node:fs';

const specs = 'openspec/changes/demo-behavior/specs';
const requiredSteps = ['GIVEN', 'WHEN', 'THEN'];
const decisions = new Set(Array.from({ length: 45 }, (_, index) =>
  `Р-${String(index + 1).padStart(2, '0')}`,
));
const scenarios = [];
const errors = [];

for (const capability of readdirSync(specs, { withFileTypes: true })) {
  if (!capability.isDirectory()) continue;

  const file = `${specs}/${capability.name}/spec.md`;
  const lines = readFileSync(file, 'utf8')
    .replace(/<!--[^]*?-->/g, (comment) => comment.replace(/[^\r\n]/g, ''))
    .split(/\r?\n/);
  let inRequirementText = false;
  let scenario;
  let fence;

  for (const [index, line] of lines.entries()) {
    const fenceMarker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (fenceMarker?.[1][0] === fence[0] && fenceMarker[1].length >= fence.length && !fenceMarker[2].trim()) {
        fence = undefined;
      }
      continue;
    }
    if (fenceMarker) {
      fence = fenceMarker[1];
      continue;
    }

    // Учитываем ссылки на решения только в тексте требования до первого сценария.
    const heading = /^ {0,3}(#{1,6})[ \t]+(.*)$/.exec(line);
    if (heading && heading[1].length <= 4) {
      inRequirementText = heading[1] === '###' && /^Requirement:/i.test(heading[2]);
      scenario = undefined;
      const declaration = heading[1] === '####' && /^Scenario:\s*(.*)$/i.exec(heading[2]);
      if (declaration) {
        const id = /^\[([^\s\[\]]+)\]/.exec(declaration[1])?.[1];
        scenario = { id, location: `${file}:${index + 1}`, steps: new Set() };
        scenarios.push(scenario);
      }
      continue;
    }

    if (inRequirementText) {
      for (const [decision] of line.matchAll(/(?<![\p{L}\p{N}_])Р-\d{2}(?![\p{L}\p{N}_])/gu)) {
        decisions.delete(decision);
      }
    }
    const step = /^\s*[-+*]\s+\*\*(GIVEN|WHEN|THEN)\*\*\s+\S/.exec(line)?.[1];
    if (scenario && step) scenario.steps.add(step);
  }
}

const declarations = new Map();
for (const { id, location, steps } of scenarios) {
  if (!id) {
    errors.push(`${location}: В заголовке сценария нужен ID в квадратных скобках`);
  } else if (declarations.has(id)) {
    errors.push(`${location}: Повтор ID [${id}], первое объявление — ${declarations.get(id)}`);
  } else {
    declarations.set(id, location);
  }

  const missingSteps = requiredSteps.filter((step) => !steps.has(step));
  if (missingSteps.length) {
    errors.push(`${location}: В сценарии [${id ?? '?'}] отсутствуют шаги ${missingSteps.join(', ')}`);
  }
}

if (decisions.size) errors.push(`${specs}: В требованиях нет ссылок на решения ${[...decisions].join(', ')}`);

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`OpenSpec: ${scenarios.length} сценариев с уникальными ID и шагами GIVEN, WHEN, THEN. Решения Р-01–Р-45 покрыты.`);
}
