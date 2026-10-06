import * as fs from 'fs';
import * as path from 'path';
import { renderService } from '../src/services/render.service';
import { storageService } from '../src/services/storage.service';
import { RenderRequest, RenderRequestSchema } from '../src/schemas/render.schema';

import * as crypto from 'crypto';

async function runTestSuite() {
  console.log('===============================================================');
  console.log('🧪 PPTX Studio - Suite Completa de Validação do Processor');
  console.log('===============================================================\n');

  let passedTests = 0;
  let totalTests = 0;

  function assertTest(name: string, condition: boolean, details?: string) {
    totalTests++;
    if (condition) {
      console.log(`  ✅ [PASS] ${name}`);
      passedTests++;
    } else {
      console.error(`  ❌ [FAIL] ${name} - ${details || 'Assertion failed'}`);
      throw new Error(`Test failed: ${name}`);
    }
  }

  // =========================================================================
  // TESTE 1: Renderização com Sucesso do Vertical Slice (3 Layouts do MVP)
  // =========================================================================
  console.log('🔹 Teste 1: Geração de Deck Válido (title_slide, bullet_points, two_columns)');
  const validJobId = crypto.randomUUID();

  const validPayload: RenderRequest = {
    job_id: validJobId,
    presentation_title: 'PPTX Studio Vertical Slice Test',
    theme_config: {
      primary_color: '0F172A',
      secondary_color: '3B82F6',
      accent_color: '10B981',
      background_color: 'FFFFFF',
      font_header: 'Arial',
      font_body: 'Arial',
      aspect_ratio: '16:9',
      visual_style: 'editorial_minimal',
    },
    slides: [
      {
        slide_index: 0,
        layout_type: 'title_slide',
        title: 'PPTX Studio',
        subtitle: 'Vertical Slice do Processor Microservice',
        structured_content: { author: 'Engineering Team', date: 'Agosto 2026' },
        speaker_notes: 'Slide de abertura demonstrando renderização nativa de PowerPoint.',
        asset_mappings: [],
      },
      {
        slide_index: 1,
        layout_type: 'bullet_points',
        title: 'Objetivos Principais',
        subtitle: 'O que este microserviço precisa demonstrar com excelência',
        structured_content: {
          bullets: [
            'Geração nativa de arquivos .pptx (OpenXML 100% editável)',
            'Conversão headless para PDF e extração de thumbnails PNG',
            'Isolamento completo e auditoria com SHA-256 e manifest.json',
          ],
        },
        speaker_notes: 'Destacar o isolamento e a performance da geração.',
        asset_mappings: [],
      },
      {
        slide_index: 2,
        layout_type: 'two_columns',
        title: 'Arquitetura e Separação de Responsabilidades',
        subtitle: 'Divisão clara entre orquestração de IA e compilação binária',
        structured_content: {
          left_column: {
            heading: 'n8n Orchestrator',
            bullets: ['Gerencia prompts com LLMs', 'Sintetiza e expande slide_specs', 'Dispara callbacks de telemetria'],
          },
          right_column: {
            heading: 'pptx-processor',
            bullets: ['Renderiza formas e layouts nativos', 'Executa validação de integridade ZIP', 'Gera previews visuais rápidos'],
          },
        },
        speaker_notes: 'Explicar a resiliência proporcionada pela separação de containers.',
        asset_mappings: [],
      },
    ],
  };

  const startTime = Date.now();
  const result = await renderService.renderDeck(validPayload);
  const duration = Date.now() - startTime;

  assertTest('Status retornado é "completed"', result.status === 'completed');
  assertTest('Tempo de execução aceitável (< 4000ms)', duration < 4000);

  const pptxPath = storageService.resolveStorageKey(result.artifacts.pptx.storage_key);
  assertTest('Arquivo .pptx gerado existe fisicamente no disco', fs.existsSync(pptxPath));
  assertTest('Arquivo .pptx não está vazio (> 0 bytes)', fs.statSync(pptxPath).size > 0);
  assertTest('Hash SHA-256 do .pptx tem 64 caracteres hexadecimais', result.artifacts.pptx.sha256.length === 64);

  const manifestPath = path.join(storageService.getGeneratedDir(validJobId), 'manifest.json');
  assertTest('manifest.json foi gravado em /data/generated/:job_id/', fs.existsSync(manifestPath));

  const scratchDir = storageService.getScratchDir(validJobId);
  assertTest('Diretório /data/scratch/:job_id/ foi purgado após o término', !fs.existsSync(scratchDir));

  // =========================================================================
  // TESTE 2: Idempotência de Execução
  // =========================================================================
  console.log('\n🔹 Teste 2: Validação de Idempotência (mesmo job_id já existente)');
  const rerunResult = await renderService.renderDeck(validPayload);
  assertTest('Chamada repetida retorna status "completed"', rerunResult.status === 'completed');
  assertTest('SHA-256 é idêntico ao da primeira execução', rerunResult.artifacts.pptx.sha256 === result.artifacts.pptx.sha256);

  // =========================================================================
  // TESTES 3-9: Bateria de Testes Negativos Obrigatórios
  // =========================================================================
  console.log('\n🔹 Testes 3 a 8: Validações de Segurança e Schema (Testes Negativos)');

  // 3. job_id inválido (não UUID)
  const invalidJobIdPayload = { ...validPayload, job_id: 'not-a-uuid-123' };
  const res3 = RenderRequestSchema.safeParse(invalidJobIdPayload);
  assertTest('Rejeita job_id que não é UUID v4', !res3.success);

  // 4. job_id com Directory Traversal (../)
  const pathTraversalJobIdPayload = { ...validPayload, job_id: '../../etc/passwd' };
  const res4 = RenderRequestSchema.safeParse(pathTraversalJobIdPayload);
  assertTest('Rejeita job_id com caracteres de path traversal (../)', !res4.success);

  // 5. storage_key absoluto ou com Directory Traversal
  const invalidStorageKeyPayload = {
    ...validPayload,
    job_id: '660e8400-e29b-41d4-a716-446655440001',
    slides: [
      {
        ...validPayload.slides[0],
        asset_mappings: [{ placeholder_id: 'logo', storage_key: '/etc/shadow' }],
      },
    ],
  };
  const res5 = RenderRequestSchema.safeParse(invalidStorageKeyPayload);
  assertTest('Rejeita storage_key com caminho absoluto (/etc/shadow)', !res5.success);

  const traversalStorageKeyPayload = {
    ...validPayload,
    job_id: '660e8400-e29b-41d4-a716-446655440002',
    slides: [
      {
        ...validPayload.slides[0],
        asset_mappings: [{ placeholder_id: 'logo', storage_key: '../secret/keys.json' }],
      },
    ],
  };
  const res6 = RenderRequestSchema.safeParse(traversalStorageKeyPayload);
  assertTest('Rejeita storage_key com path traversal (../secret)', !res6.success);

  // 6. Slides vazio
  const emptySlidesPayload = { ...validPayload, job_id: '660e8400-e29b-41d4-a716-446655440003', slides: [] };
  const res7 = RenderRequestSchema.safeParse(emptySlidesPayload);
  assertTest('Rejeita payload com array de slides vazio', !res7.success);

  // 7. Layout não suportado no MVP
  const invalidLayoutPayload = {
    ...validPayload,
    job_id: '660e8400-e29b-41d4-a716-446655440004',
    slides: [
      {
        ...validPayload.slides[0],
        layout_type: 'unsupported_3d_canvas_layout' as any,
      },
    ],
  };
  const res8 = RenderRequestSchema.safeParse(invalidLayoutPayload);
  assertTest('Rejeita layout_type não homologado para o MVP', !res8.success);

  // 8. Cor hexadecimal inválida
  const invalidColorPayload = {
    ...validPayload,
    job_id: '660e8400-e29b-41d4-a716-446655440005',
    theme_config: {
      ...validPayload.theme_config,
      primary_color: 'NOT_A_COLOR_HEX',
    },
  };
  const res9 = RenderRequestSchema.safeParse(invalidColorPayload);
  assertTest('Rejeita theme_config com cor hexadecimal inválida', !res9.success);

  console.log('\n===============================================================');
  console.log(`🎉 Resumo da Bateria: ${passedTests}/${totalTests} Testes APROVADOS!`);
  console.log('===============================================================\n');
}

if (require.main === module) {
  runTestSuite().catch((err) => {
    console.error('\n❌ Erro fatal na suíte de testes:', err);
    process.exit(1);
  });
}
