import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) {
  throw new Error('Usage: node repair-n8n-presentation-spec.mjs export.json repaired.json');
}

const raw = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
const workflows = Array.isArray(raw) ? raw : [raw];
const workflow = workflows.find((item) => item.id === '2QaYJOqfyK2WY58Q');
if (!workflow) throw new Error('OutDeck workflow not found');
const findNode = (name) => {
  const node = workflow.nodes.find((item) => item.name === name);
  if (!node) throw new Error('Missing workflow node: ' + name);
  return node;
};

const composer = findNode('Compositor Visual');
const validator = findNode('Validar presentation_spec');
const processor = findNode('Chamar Processor');
const validatorPath = fileURLToPath(new URL('./presentation-spec-validator.js.txt', import.meta.url));
validator.parameters.jsCode = fs.readFileSync(validatorPath, 'utf8');
const promptClarification = '\n\nFORMATO E SCHEMA OBRIGATÓRIOS: Retorne {"presentation_title":"...","slides":[...]}, com slides na raiz ao lado de presentation_title. O objeto style de cada elemento aceita SOMENTE z_index, rotation, opacity e shadow. Coloque font_size, font_face, color, fill_color, stroke_color, align, valign, corner_radius e demais atributos diretamente no elemento, fora de style. Todas as coordenadas frame devem estar entre 0 e 1, sem extrapolar o slide. Não invente percentuais ou resultados numéricos; se o briefing não trouxer dados, não escreva estatísticas como fatos.';
if (!String(composer.parameters.text ?? '').includes('FORMATO E SCHEMA OBRIGATÓRIOS')) composer.parameters.text = String(composer.parameters.text ?? '') + promptClarification;
processor.parameters.jsonBody = "={{ { job_id: $('Normalizar Briefing').item.json.job_id, presentation_title: $('Validar presentation_spec').item.json.presentation_spec.presentation?.title || $('Validar presentation_spec').item.json.presentation_spec.presentation_title || $('Normalizar Briefing').item.json.presentation_title, theme_config: $('Normalizar Briefing').item.json.theme_config, slides: $('Aplicar assets Pexels').item.json.slides } }}";

const output = Array.isArray(raw) ? workflows : workflow;
fs.writeFileSync(outputPath, JSON.stringify(output, null, 2) + '\n', 'utf8');
const providerTargets = Object.fromEntries(
  Object.entries(workflow.connections)
    .filter(([name]) => /Gemini|Groq|Mistral/i.test(name))
    .map(([name, value]) => [name, value.ai_languageModel?.[0]?.map((edge) => edge.node) ?? []])
);
console.log(JSON.stringify({ workflow: workflow.name, id: workflow.id, providerTargets, outputPath }));
