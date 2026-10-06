import app from '../src/server';
import * as http from 'http';
import * as crypto from 'crypto';

async function runHttpIntegrationTest() {
  console.log('===============================================================');
  console.log('🌐 PPTX Studio - Teste de Integração HTTP do Processor');
  console.log('===============================================================\n');

  const requireFullPipeline = process.env.REQUIRE_FULL_PIPELINE === 'true' || process.argv.includes('--strict');
  const testPort = 5099;
  const server = http.createServer(app);

  await new Promise<void>((resolve) => {
    server.listen(testPort, '127.0.0.1', () => {
      console.log(`[HTTP Test] Servidor de teste escutando em http://127.0.0.1:${testPort}`);
      resolve();
    });
  });

  const baseUrl = `http://127.0.0.1:${testPort}`;

  try {
    // 1. Teste GET /health
    console.log('🔹 1. Testando GET /health (Liveness)...');
    const resHealth = await fetch(`${baseUrl}/health`);
    const dataHealth = (await resHealth.json()) as any;
    console.log(`  Status: ${resHealth.status}`, dataHealth);
    if (resHealth.status !== 200 || dataHealth.status !== 'ok') {
      throw new Error(`Falha no endpoint /health: recebido status ${resHealth.status}`);
    }

    // 2. Teste GET /ready
    console.log('\n🔹 2. Testando GET /ready (Readiness)...');
    const resReady = await fetch(`${baseUrl}/ready`);
    const dataReady = (await resReady.json()) as any;
    console.log(`  Status: ${resReady.status}`, dataReady);

    const isFullEnvironment = 
      dataReady.checks?.storage_writable === true &&
      dataReady.checks?.soffice_available === true &&
      dataReady.checks?.pdftoppm_available === true;

    if (isFullEnvironment) {
      if (resReady.status !== 200 || dataReady.status !== 'ready') {
        throw new Error(`Esperado 200 (ready) com todas as dependências disponíveis, recebido ${resReady.status}`);
      }
      console.log('  ✅ Ambiente Completo detectado: Storage gravável, LibreOffice e Poppler disponíveis.');
    } else {
      if (resReady.status !== 503 || dataReady.status !== 'not_ready') {
        throw new Error(`Esperado 503 (not_ready) quando há dependências ausentes, recebido ${resReady.status}`);
      }
      console.log('  ⚠️ Ambiente Parcial detectado: Servidor retornou 503 not_ready conforme contrato.');
      console.log(`     Checks: storage_writable=${dataReady.checks?.storage_writable}, soffice_available=${dataReady.checks?.soffice_available}, pdftoppm_available=${dataReady.checks?.pdftoppm_available}`);
      
      if (requireFullPipeline) {
        throw new Error('Ambiente não possui dependências completas (soffice/pdftoppm) e REQUIRE_FULL_PIPELINE=true');
      }
    }

    // 3. Teste POST /api/v1/render com payload inválido (422)
    console.log('\n🔹 3. Testando POST /api/v1/render com payload inválido (Esperado: 422)...');
    const resInvalid = await fetch(`${baseUrl}/api/v1/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ job_id: 'invalid-id' }),
    });
    const dataInvalid = (await resInvalid.json()) as any;
    console.log(`  Status: ${resInvalid.status}`, dataInvalid);
    if (resInvalid.status !== 422) {
      throw new Error(`Esperado 422, recebido ${resInvalid.status}`);
    }

    // 4. Teste POST /api/v1/render com payload válido e NOVO UUID v4
    const freshJobId = crypto.randomUUID();
    console.log(`\n🔹 4. Testando POST /api/v1/render com payload válido e NOVO UUID: ${freshJobId}...`);
    const validPayload = {
      job_id: freshJobId,
      presentation_title: 'HTTP Integration Test Deck',
      theme_config: {
        primary_color: '0F172A',
        secondary_color: '3B82F6',
        accent_color: '10B981',
      },
      slides: [
        {
          slide_index: 0,
          layout_type: 'title_slide',
          title: 'Teste HTTP Real',
          subtitle: 'Validando endpoints Express e PptxGenJS',
          structured_content: { author: 'HTTP Test Bot' },
        },
        {
          slide_index: 1,
          layout_type: 'bullet_points',
          title: 'Resultados do Teste',
          subtitle: 'Status da validação',
          structured_content: {
            bullets: ['Endpoint /health OK', 'Endpoint /ready OK', 'Endpoint /api/v1/render OK'],
          },
        },
        {
          slide_index: 2,
          layout_type: 'two_columns',
          title: 'Validação de Pipelines',
          subtitle: 'PPTX + PDF + Previews',
          structured_content: {
            left_column: { heading: 'Geração Binária', bullets: ['OpenXML .pptx nativo', 'ZIP integrity check'] },
            right_column: { heading: 'Visual Assets', bullets: ['LibreOffice PDF conversion', 'Poppler PNG thumbnails'] },
          },
        },
      ],
    };

    const resValid = await fetch(`${baseUrl}/api/v1/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validPayload),
    });
    const dataValid = (await resValid.json()) as any;
    console.log(`  Status: ${resValid.status}`);
    console.log(JSON.stringify(dataValid, null, 2));

    if (resValid.status !== 200 || dataValid.status !== 'completed') {
      throw new Error('Falha no POST /api/v1/render com payload válido');
    }

    if (!dataValid.artifacts?.pptx?.storage_key || !dataValid.artifacts?.pptx?.sha256) {
      throw new Error('Artefato PPTX não retornado ou sem SHA-256');
    }

    const hasPdf = !!dataValid.artifacts?.pdf;
    const hasThumbnails = Array.isArray(dataValid.artifacts?.previews) && dataValid.artifacts.previews.length === validPayload.slides.length;

    if (isFullEnvironment || requireFullPipeline) {
      if (!hasPdf) {
        throw new Error('Ambiente de produção/completo falhou ao gerar artefato PDF');
      }
      if (!hasThumbnails) {
        throw new Error(`Ambiente de produção/completo falhou ao gerar as ${validPayload.slides.length} previews`);
      }
      console.log(`  ✅ Pipeline Completo verificado: PPTX, PDF e ${dataValid.artifacts.previews.length} thumbnails gerados com sucesso!`);
    } else {
      console.log('  ⚠️ Pipeline Parcial (Local): PPTX gerado com sucesso. Conversão para PDF e Thumbnails pendentes de execução no container Docker/Linux.');
    }

    // 5. Teste de Idempotência HTTP com o mesmo job_id
    console.log(`\n🔹 5. Testando Idempotência com o mesmo job_id (${freshJobId})...`);
    const resIdempotent = await fetch(`${baseUrl}/api/v1/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validPayload),
    });
    const dataIdempotent = (await resIdempotent.json()) as any;
    console.log(`  Status: ${resIdempotent.status}`);
    if (resIdempotent.status !== 200 || dataIdempotent.artifacts.pptx.sha256 !== dataValid.artifacts.pptx.sha256) {
      throw new Error('Falha na verificação de idempotência HTTP');
    }
    console.log('  ✅ Idempotência comprovada: Retornou o manifest em cache com SHA-256 correspondente.');

    // Sumário final
    console.log('\n===============================================================');
    if (isFullEnvironment) {
      console.log('🎉 SUCESSO TOTAL: PIPELINE COMPLETO APROVADO (PPTX + PDF + THUMBNAILS)');
    } else {
      console.log('⚠️ SUCESSO PARCIAL (AMBINETE LOCAL/WINDOWS):');
      console.log('   - /health (200 OK): Aprovado');
      console.log('   - /ready (503 Not Ready - dependências ausentes): Aprovado');
      console.log('   - Validação de Payload Zod (422): Aprovado');
      console.log('   - Geração Binária PPTX & SHA-256: Aprovado');
      console.log('   - Idempotência: Aprovado');
      console.log('   - PDF & Thumbnails: PENDENTES DE VALIDAÇÃO DOCKER NO LINUX');
    }
    console.log('===============================================================\n');
  } finally {
    server.close(() => {
      process.exit(0);
    });
  }
}

if (require.main === module) {
  runHttpIntegrationTest().catch((err) => {
    console.error('❌ Erro no teste HTTP:', err);
    process.exit(1);
  });
}

