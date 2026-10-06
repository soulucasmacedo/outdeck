import hashlib,json,sys,uuid
from pathlib import Path
release=Path(sys.argv[1])
workflow=json.loads((release/'workflow-before.json').read_text())
w=workflow[0]
assert w['id']=='outdeckrefv5a1005'
nodes={n['name']:n for n in w['nodes']}
failed=next(n for n in nodes if n.startswith('Status - FAILED'))
gate_code=(release/'provider-response.js').read_text()
dest=lambda name:{'node':name,'type':'main','index':0}
added=[]
for suffix,http_name,validator in [('Copy','Workers AI - Copy e Storyboard','Validar copy inicial'),('Revisão','Workers AI - Revisar copy','Validar copy revisada')]:
    http=nodes[http_name]
    assert http['parameters']['url'].endswith('/ai/run/@cf/openai/gpt-oss-120b'), 'Provider was changed by user; inspect before patching'
    assert w['connections'][http_name]['main'][0]==[dest(validator)]
    options=http['parameters'].setdefault('options',{})
    assert 'response' not in options, 'Unexpected existing response configuration'
    options['response']={'response':{'fullResponse':True,'neverError':True,'responseFormat':'autodetect'}}
    gate='Conferir resposta Workers AI - '+suffix
    condition='Repetir Workers AI - '+suffix
    wait='Aguardar Workers AI - '+suffix
    approved='Resposta Workers AI aprovada - '+suffix
    assert all(name not in nodes for name in [gate,condition,wait,approved])
    x,y=http['position'];y=y-300
    new_nodes=[
      {'name':gate,'type':'n8n-nodes-base.code','typeVersion':2,'position':[x+230,y],'onError':'continueErrorOutput','parameters':{'mode':'runOnceForAllItems','jsCode':gate_code}},
      {'name':condition,'type':'n8n-nodes-base.if','typeVersion':2.2,'position':[x+450,y],'parameters':{'conditions':{'options':{'caseSensitive':True,'leftValue':'','typeValidation':'strict','version':2},'conditions':[{'id':str(uuid.uuid4()),'leftValue':'={{ $json._outdeck_ai.retry }}','rightValue':'','operator':{'type':'boolean','operation':'true','singleValue':True}}],'combinator':'and'},'options':{}}},
      {'name':wait,'type':'n8n-nodes-base.wait','typeVersion':1.1,'position':[x+450,y-230],'webhookId':str(uuid.uuid4()),'parameters':{'resume':'timeInterval','amount':'={{ $json._outdeck_ai.delay_seconds }}','unit':'seconds'}},
      {'name':approved,'type':'n8n-nodes-base.code','typeVersion':2,'position':[x+670,y],'onError':'continueErrorOutput','parameters':{'mode':'runOnceForAllItems','jsCode':'return $input.all();'}},
    ]
    for node in new_nodes:node['id']=str(uuid.uuid4());w['nodes'].append(node);added.append(node['name'])
    w['connections'][http_name]={'main':[[dest(gate)],[dest(failed)]]}
    w['connections'][gate]={'main':[[dest(condition)],[dest(failed)]]}
    w['connections'][condition]={'main':[[dest(wait)],[dest(approved)]]}
    w['connections'][wait]={'main':[[dest(http_name)]]}
    w['connections'][approved]={'main':[[dest(validator)],[dest(failed)]]}
    # Built-in retries remain for transport failures. HTTP errors now go through
    # the response gate, so daily quota failures are never retried.
    http['notes']='HTTP completo para distinguir cota 3036 de capacidade 3040. Retentativas espaçadas e limitadas; revisão editorial recebe apenas respostas de IA bem-sucedidas.'
repair=nodes['Preparar revisão de copy']['parameters']
old_raw="const raw=$items('Workers AI - Copy e Storyboard',0,0)[0]?.json??{};"
assert old_raw in repair['jsCode']
repair['jsCode']=repair['jsCode'].replace(old_raw,"const raw=$items('Resposta Workers AI aprovada - Copy',0,0)[0]?.json??{};")
callback=nodes[failed]['parameters']['jsonBody']
old="message:'A geração foi interrompida por uma falha de conteúdo, mídia ou renderização. Consulte a execução do Reference Studio v5.'"
new="message:String($json.error?.message || $json.error || 'A geração foi interrompida. Seu briefing foi preservado.').replace(/Bearer\\s+\\S+/gi,'[redacted]').slice(0,400)"
assert old in callback
nodes[failed]['parameters']['jsonBody']=callback.replace(old,new)
w['versionId']=str(uuid.uuid4())
for key in ['activeVersionId','activeVersion','triggerCount','shared','createdAt','updatedAt']:w.pop(key,None)
(release/'workflow-after.json').write_text(json.dumps(workflow,ensure_ascii=False))
before=json.loads((release/'workflow-before.json').read_text())[0]
assert before['connections']['Compor slides - Regras editoriais OutDeck']==w['connections']['Compor slides - Regras editoriais OutDeck']
for node in before['nodes']:
    current=next(n for n in w['nodes'] if n['id']==node['id'])
    if node['name'].startswith('Workers AI'):
        assert current['parameters']['url']==node['parameters']['url']
        assert current['parameters']['jsonBody']==node['parameters']['jsonBody']
        for key in ['headerParameters','authentication','genericAuthType']:
            assert current['parameters'].get(key)==node['parameters'].get(key)
        assert current.get('credentials')==node.get('credentials')
    elif node['name']=='Preparar revisão de copy':
        old=json.loads(json.dumps(node));new=json.loads(json.dumps(current));old['parameters'].pop('jsCode');new['parameters'].pop('jsCode');assert old==new
    elif node['name']!=failed:assert current==node,'Unrelated node changed: '+node['name']
print(json.dumps({'new_nodes':added,'model':'unchanged','credentials':'preserved','compositor_palette_api':'untouched'}))
