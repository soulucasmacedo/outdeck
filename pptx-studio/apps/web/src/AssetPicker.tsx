import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { ArrowUpRight, ImagePlus, Search, Upload, X } from 'lucide-react';
import { api, uploadAsset } from './api';
import type { AssetReference, PexelsPhoto } from './types';

type SearchResult = { photos: PexelsPhoto[]; attribution: { label: string; url: string } };

export default function AssetPicker({ assets, onChange, onCreated, onBusyChange, pexelsEnabled=true, maxAssets=8, maxUploadBytes=12*1024*1024 }: {
  assets: AssetReference[];
  onChange: (assets: AssetReference[]) => void;
  onCreated?: (asset:AssetReference)=>void;
  onBusyChange?: (busy:boolean)=>void;
  pexelsEnabled?:boolean;
  maxAssets?:number;
  maxUploadBytes?:number;
}) {
  const [query, setQuery] = useState('');
  const [photos, setPhotos] = useState<PexelsPhoto[]>([]);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [loadingPhoto, setLoadingPhoto] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const operation=useRef(false),searchRequest=useRef<AbortController|null>(null);
  const limit=Math.min(8,maxAssets),uploadLimit=Math.min(12*1024*1024,maxUploadBytes);
  const uploadMB=Math.round(uploadLimit/1024/1024);
  const working = uploading || loadingPhoto!==null;
  useEffect(()=>{onBusyChange?.(working);},[working,onBusyChange]);
  useEffect(()=>()=>{searchRequest.current?.abort();onBusyChange?.(false);},[onBusyChange]);

  async function search() {
    if (query.trim().length < 2) return;
    searchRequest.current?.abort();const controller=new AbortController();searchRequest.current=controller;
    setLoadingSearch(true);
    setError('');
    try {
      const result = await api<SearchResult>(`/media/pexels/search?q=${encodeURIComponent(query.trim())}&orientation=landscape&per_page=12`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});
      if(controller.signal.aborted)return;
      setPhotos(result.photos);
      if(!result.photos.length)setError('Nenhuma foto encontrada. Tente outro assunto ou anexe uma imagem.');
    } catch (err) {
      if(controller.signal.aborted)return;
      setError(err instanceof Error ? err.message : 'Não foi possível buscar imagens.');
    } finally {
      if(!controller.signal.aborted)setLoadingSearch(false);
    }
  }

  async function addPhoto(photo: PexelsPhoto) {
    if(operation.current||assets.some(asset=>asset.source_url===photo.pexels_url))return;
    if (assets.length >= limit) { setError(`Você pode anexar até ${limit} imagens por apresentação.`); return; }
    operation.current=true;
    setLoadingPhoto(photo.id);
    setError('');
    try {
      const asset = await api<AssetReference>('/media/pexels/import', {
        method: 'POST', body: JSON.stringify({ photoId: photo.id }),
      });
      onCreated?.(asset);
      onChange([...assets, { ...asset, label: photo.alt || `Foto de ${photo.photographer}` }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível adicionar essa foto.');
    } finally {
      operation.current=false;
      setLoadingPhoto(null);
    }
  }

  async function addUploads(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    if(operation.current)return;
    if (assets.length + files.length > limit) { setError(`Você pode anexar até ${limit} imagens por apresentação.`); return; }
    const invalid=files.find(file=>!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>uploadLimit||file.size===0);
    if(invalid){setError(`${invalid.name}: use uma imagem PNG, JPG ou WebP válida de até ${uploadMB} MB.`);return;}
    operation.current=true;
    setUploading(true);
    setError('');
    const uploaded: AssetReference[] = [];
    try {
      for (const file of files) {
        const asset = await uploadAsset(file);
        onCreated?.(asset);
        uploaded.push({ ...asset, label: file.name });
      }
      onChange([...assets, ...uploaded]);
    } catch (err) {
      if (uploaded.length) onChange([...assets, ...uploaded]);
      setError(err instanceof Error ? err.message : 'Não foi possível enviar essa imagem.');
    } finally {
      operation.current=false;
      setUploading(false);
    }
  }

  function removeAsset(asset:AssetReference) { onChange(assets.filter(item=>item.asset_id!==asset.asset_id)); }

  return <section className="asset-picker" aria-label="Imagens de referência">
    <div className="asset-picker-heading"><div><strong>Imagens para o agente escolher</strong><p>Anexe referências próprias ou pesquise no Pexels. O agente decide em quais slides cada imagem ajuda a mensagem.</p></div>
      <label className="asset-upload"><input type="file" aria-label="Anexar imagens" accept="image/png,image/jpeg,image/webp" multiple onChange={(event) => void addUploads(event)} disabled={working || assets.length >= limit} /><Upload size={15} />{uploading ? 'Enviando…' : 'Anexar imagens'}</label>
    </div>
    {pexelsEnabled?<div className="asset-search"><Search size={16}/><input aria-label="Buscar fotos no Pexels" value={query} onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();if(!loadingSearch)void search();}}} placeholder="Buscar uma ideia visual, lugar, objeto ou atmosfera" maxLength={120}/><button type="button" onClick={()=>void search()} disabled={loadingSearch||query.trim().length<2}>{loadingSearch?'Buscando…':'Buscar no Pexels'}</button></div>:<p>Busca automática de fotos indisponível. Você pode anexar suas imagens.</p>}
    <div className="pexels-credit">Busca fornecida por <a href="https://www.pexels.com" target="_blank" rel="noreferrer">Pexels <ArrowUpRight size={12} /></a>. As fotos são baixadas para o projeto e permanecem editáveis no deck.</div>
    {error && <div className="asset-error" role="status">{error}</div>}
    {photos.length > 0 && <div className="pexels-grid">{photos.map((photo) => {
      const alreadyAdded = assets.some((asset) => asset.source_url === photo.pexels_url);
      return <article className="pexels-card" key={photo.id}>
        <img src={photo.preview_url} alt={photo.alt || `Foto de ${photo.photographer}`} loading="lazy" />
        <div><a href={photo.photographer_url} target="_blank" rel="noreferrer">{photo.photographer}</a><button type="button" onClick={() => void addPhoto(photo)} disabled={alreadyAdded || working || assets.length >= limit}>{alreadyAdded ? 'Adicionada' : loadingPhoto === photo.id ? 'Importando…' : <><ImagePlus size={13} /> Usar foto</>}</button></div>
      </article>;
    })}</div>}
    {assets.length>0&&<div className="selected-assets"><span>Imagens disponíveis ({assets.length}/{limit})</span><div>{assets.map(asset=><span className="selected-asset" key={asset.asset_id}><i>{asset.source==='pexels'?'P':'↑'}</i><input aria-label="Descrever imagem" title="Descreva o assunto da imagem para orientar a seleção" value={asset.label||asset.alt_text||''} maxLength={200} onChange={event=>onChange(assets.map(item=>item.asset_id===asset.asset_id?{...item,label:event.target.value,alt_text:event.target.value}:item))}/>{asset.photographer&&<small>por {asset.photographer}</small>}<button type="button" onClick={()=>removeAsset(asset)} disabled={working} aria-label={`Remover ${asset.label||'imagem'} do briefing`}><X size={13}/></button></span>)}</div></div>}
    <p className="asset-limit">Até {limit} imagens, PNG/JPG/WebP, máximo {uploadMB} MB por arquivo.</p>
  </section>;
}
