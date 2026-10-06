const fs=require('node:fs');
const base='http://127.0.0.1:8084/api/v1',headers={Authorization:'Bearer '+process.env.OUTDECK_API_TOKEN,'Content-Type':'application/json'};
const queries=['woman natural portrait','creative team design studio','ceramic skincare product'];
(async()=>{
  const result=[];
  for(const query of queries){
    const res=await fetch(base+'/media/pexels/search?q='+encodeURIComponent(query)+'&per_page=6&orientation=portrait',{headers});
    const found=await res.json();if(!res.ok)throw new Error('Busca de preview: HTTP '+res.status);
    const selected=query.includes('product')?found.photos.filter(p=>/produto|pote|frasco|creme|product|bottle|jar|cream/i.test(p.alt)):found.photos;
    for(const photo of selected.slice(0,2)){
      const response=await fetch(base+'/media/pexels/import',{method:'POST',headers,body:JSON.stringify({photoId:photo.id})});
      const asset=await response.json();if(!response.ok)throw new Error('Importação de preview: HTTP '+response.status);
      result.push({query,photo,asset});
    }
  }
  fs.writeFileSync('/tmp/outdeck-v5-preview-media.json',JSON.stringify(result),{mode:0o600});
  console.log(JSON.stringify({preview_photos:result.length,subjects:queries}));
})().catch(e=>{console.error(e.message);process.exitCode=1});
