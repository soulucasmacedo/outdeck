const repairRequest = $items('Preparar revisão de copy', 0, 0)[0].json;
const repairedPlan = decodeCopyJson(copyResponseContent($input.first().json));
let finalPlan = repairedPlan;
if (repairRequest.mode === 'targeted') {
  const patches = repairedPlan?.slides_outline ?? repairedPlan?.slides;
  const expected = new Set(repairRequest.target_indices);
  if (!Array.isArray(patches) || patches.length !== expected.size) throw new Error('Revisão incompleta: faltam slides solicitados.');
  const replacements = new Map();
  for (const slide of patches) {
    if (!slide || !Number.isInteger(slide.slide_index) || !expected.has(slide.slide_index) || replacements.has(slide.slide_index)) throw new Error('Índice inválido ou duplicado na revisão de copy.');
    replacements.set(slide.slide_index, slide);
  }
  const original = repairRequest.original_plan;
  finalPlan = {...original,slides_outline:original.slides_outline.map((slide,index)=>replacements.get(index)??slide)};
}
const validatedResponse = {choices:[{finish_reason:'stop',message:{content:JSON.stringify(finalPlan)}}]};
