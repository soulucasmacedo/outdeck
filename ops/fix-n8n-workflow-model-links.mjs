import fs from 'node:fs';

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) throw new Error('Usage: fix-n8n-workflow-model-links.mjs input.json output.json');

const workflows = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
const workflow = workflows.find((item) => item.id === '2QaYJOqfyK2WY58Q');
if (!workflow) throw new Error('OutDeck workflow not found');

for (const outputs of Object.values(workflow.connections)) {
  for (const edges of outputs.ai_languageModel ?? []) {
    for (let index = edges.length - 1; index >= 0; index--) {
      if (edges[index].node === 'Gemini Planner') edges.splice(index, 1);
    }
  }
}

const model = workflow.connections['Google Gemini Chat Model'];
if (!model?.ai_languageModel?.[0]) throw new Error('Google Gemini Chat Model output is missing');
model.ai_languageModel[0].push({ node: 'Gemini Planner', type: 'ai_languageModel', index: 0 });

const plannerLinks = Object.values(workflow.connections).flatMap((outputs) =>
  (outputs.ai_languageModel ?? []).flat().filter((edge) => edge.node === 'Gemini Planner'),
);
if (plannerLinks.length !== 1) throw new Error(`Expected exactly one planner model edge, got ${plannerLinks.length}`);

fs.writeFileSync(outputPath, JSON.stringify(workflows, null, 2));
console.log(JSON.stringify({ workflowId: workflow.id, plannerModelEdges: plannerLinks.length }));
