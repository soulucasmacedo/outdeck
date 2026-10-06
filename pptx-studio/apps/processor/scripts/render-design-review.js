const { randomUUID } = require('node:crypto');

const endpoint = process.env.PROCESSOR_URL || 'http://127.0.0.1:5000/api/v1/render';
const styles = ['editorial_minimal', 'executive_dark', 'bold_future'];

function sampleSlides() {
  return [
    {
      slide_index: 0, layout_type: 'title_slide',
      title: 'A nova frente de crescimento não está em mais um canal.',
      subtitle: 'Está no modo como conectamos sinal, contexto e decisão.',
      structured_content: { eyebrow: 'OUTDECK  /  GROWTH STRATEGY', author: 'Estratégia de produto', date: 'Outubro 2026' },
    },
    {
      slide_index: 1, layout_type: 'bullet_points', title: 'O sinal já mudou',
      subtitle: 'Três mudanças estão redesenhando a categoria.',
      structured_content: { eyebrow: '01  /  CATEGORY SHIFT', bullets: [
        'A distribuição ficou barata; a atenção, mais disputada.',
        'Dados em tempo real encurtaram o ciclo entre hipótese e decisão.',
        'Equipes pequenas agora lançam com a velocidade de uma plataforma.',
        'A experiência virou o principal diferencial percebido pelo cliente.',
      ] },
    },
    {
      slide_index: 2, layout_type: 'two_columns', title: 'A escolha que temos pela frente',
      subtitle: 'O custo de esperar cresce a cada ciclo de planejamento.',
      structured_content: {
        eyebrow: '02  /  STRATEGIC CHOICE',
        left_column: { heading: 'O custo da inércia', bullets: ['Mais investimento para recuperar atenção', 'Aprendizado lento e decisões tardias', 'Proposta cada vez mais fácil de copiar'] },
        right_column: { heading: 'A vantagem de agir', bullets: ['Testes menores com sinais mais claros', 'Aprendizado acumulado a cada lançamento', 'Uma experiência que cria preferência'] },
      },
    },
    {
      slide_index: 3, layout_type: 'stat_highlight', title: 'Uma mudança que se paga',
      subtitle: 'A velocidade melhora quando o aprendizado vira sistema.',
      structured_content: { eyebrow: '03  /  THE UPSIDE', metrics: [
        { value: '3,2×', label: 'mais experimentos por ciclo', detail: 'Com hipóteses menores e revisão semanal.', delta: '+38% no trimestre' },
        { value: '12 dias', label: 'do sinal à decisão', detail: 'Menos espera entre equipes e canais.', delta: '−41% de tempo' },
      ] },
    },
    {
      slide_index: 4, layout_type: 'quote', title: 'A ideia que guia a execução',
      structured_content: { eyebrow: '04  /  PRINCIPLE', quote: 'Velocidade só importa quando a decisão continua sendo boa.', attribution: 'Princípio de produto', role: 'OutDeck Strategy Notes' },
    },
    {
      slide_index: 5, layout_type: 'table_grid', title: 'Um plano para os próximos 90 dias',
      subtitle: 'A sequência protege foco sem perder ritmo.',
      structured_content: { eyebrow: '05  /  FIRST 90 DAYS', columns: ['Fase', 'Prioridade', 'Sinal de avanço'], rows: [
        ['01 — Descobrir', 'Escolher duas jornadas', 'Hipóteses com linha de base'],
        ['02 — Provar', 'Testar três intervenções', 'Sinal de conversão consistente'],
        ['03 — Escalar', 'Automatizar o que funciona', 'Custo por aprendizado menor'],
      ] },
    },
    {
      slide_index: 6, layout_type: 'closing_slide', title: 'Comece pequeno. Mude o padrão.',
      subtitle: 'O próximo ciclo pode provar mais do que o último.',
      structured_content: { eyebrow: 'OUTDECK  /  NEXT', takeaway: 'Uma equipe. Uma jornada. Um sinal que mereça escala.', cta: 'Escolha a primeira hipótese' },
    },
  ];
}

async function renderStyle(style) {
  const jobId = randomUUID();
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.INTERNAL_API_TOKEN ? { 'X-Internal-Token': process.env.INTERNAL_API_TOKEN } : {}),
    },
    body: JSON.stringify({
      job_id: jobId,
      presentation_title: `OutDeck — revisão visual (${style})`,
      theme_config: { visual_style: style, aspect_ratio: '16:9' },
      slides: sampleSlides(),
    }),
    signal: AbortSignal.timeout(120000),
  });
  const result = await response.json();
  if (!response.ok || result.status !== 'completed') {
    throw new Error(`${style}: processor returned ${response.status} ${JSON.stringify(result)}`);
  }
  return {
    style,
    jobId,
    status: result.status,
    slideCount: sampleSlides().length,
    pptxBytes: result.artifacts?.pptx?.size_bytes,
    pdfBytes: result.artifacts?.pdf?.size_bytes,
    thumbnailCount: result.artifacts?.thumbnails?.length || 0,
    validation: result.validation,
  };
}

(async () => {
  const summaries = [];
  for (const style of styles) summaries.push(await renderStyle(style));
  process.stdout.write(`${JSON.stringify(summaries, null, 2)}\n`);
})().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
