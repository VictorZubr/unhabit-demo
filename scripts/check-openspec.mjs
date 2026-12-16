import { existsSync, readdirSync, readFileSync } from 'node:fs';

function directories(path) {
  return readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

const changes = 'openspec/changes';
const specRoots = [
  'openspec/specs',
  ...directories(changes)
    .filter((change) => change !== 'archive')
    .map((change) => `${changes}/${change}/specs`),
];
const specFiles = specRoots.filter(existsSync).flatMap((root) =>
  directories(root).map((capability) => ({ capability, file: `${root}/${capability}/spec.md` })),
);
const requiredSteps = ['GIVEN', 'WHEN', 'THEN'];
const decisions = new Set(Array.from({ length: 45 }, (_, index) =>
  `Р-${String(index + 1).padStart(2, '0')}`,
));
const scenarios = [];
const labels = ['Дано', 'Действие', 'Ожидание'];
const cards = new Map();
for (const area of ['access', 'habits', 'episodes', 'progress', 'demo-panel']) {
  const path = 'docs/acceptance/' + area + '.md';
  for (const card of readFileSync(path, 'utf8').split(/^### /m).slice(1)) {
    const [title] = card.split(/\r?\n/);
    const lines = card.split(/\r?\n/).filter(line => /^- \*\*(Дано|Действие|Ожидание)\*\*/.test(line));
    const key = area + '/' + title;
    if (cards.has(key)) throw Error('Повтор карточки ' + key);
    cards.set(key, lines);
  }
}
const errors = [];

for (const { capability, file } of specFiles) {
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
        scenario = { id, key: capability + '/' + declaration[1], original: [], location: `${file}:${index + 1}`, steps: new Set() };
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
    if (scenario && step) {
      scenario.steps.add(step);
      const label = labels[requiredSteps.indexOf(step)];
      scenario.original.push('- **' + label + '** — ' + line.split('**' + step + '**')[1].trim());
    }
  }
}

const declarations = new Map();
for (const { id, location, steps, key, original } of scenarios) {
  if (original.length !== 3 || JSON.stringify(cards.get(key)) !== JSON.stringify(original)) {
    errors.push(location + ' — расхождение с реестром в области, заголовке или шагах ' + key);
  }
  cards.delete(key);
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

for (const key of cards.keys()) errors.push('В OpenSpec отсутствует сценарий из реестра ' + key);
if (decisions.size) errors.push(`В требованиях OpenSpec нет ссылок на решения ${[...decisions].join(', ')}`);

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`OpenSpec: ${scenarios.length} сценариев с уникальными ID и шагами GIVEN, WHEN, THEN. Решения Р-01–Р-45 покрыты. С реестром совпали заголовки и ${scenarios.length * 3} шагов.`);
}
