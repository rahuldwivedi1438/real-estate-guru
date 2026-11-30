// Add / edit project (design: ad-add-project). Size fields adapt to property type (plots vs towers/floors).
import { useEffect, useState } from 'react';
import { Banner, Button, Chip, Field, FileDrop, IconButton, Modal, SelectInput, TextArea, TextInput, Toggle, ToggleRow, useToast } from '../../../components/ui';
import { post, put } from '../../../lib/api';
import { inrShort } from '../../../lib/format';
import { useMeta } from '../../../lib/meta';

export type UnitType = { type: string; carpet: string; builtup: string; price: string; shareable?: boolean };
export type Media = { kind: string; name: string; url: string; shareable: boolean };
export type LinkItem = { label: string; url: string; shareable?: boolean };
export type Project = {
  id: number; name: string; developer: string | null; property_types: string[]; rera: string | null; possession_date: string | null; address: string | null;
  city: string | null; location: string | null; map_url: string | null; land_area: string | null; towers: number | null; floors: number | null; total_units: number | null;
  plot_sizes: string | null; unit_types: UnitType[]; amenities: string[]; links: LinkItem[]; media: Media[]; shareable: Record<string, boolean>;
  price_from: number | null; price_to: number | null; description: string | null; status: string; created_at: string;
};
const MEDIA_KINDS = ['Brochure', 'Price list', 'Floor plans', 'Site map', 'Sample unit image', 'Video', 'Document'];

const empty = (): Omit<Project, 'id' | 'created_at'> => ({
  name: '', developer: '', property_types: [], rera: '', possession_date: '', address: '', city: '', location: '', map_url: '', land_area: '', towers: null, floors: null,
  total_units: null, plot_sizes: '', unit_types: [{ type: '', carpet: '', builtup: '', price: '' }], amenities: [], links: [], media: [],
  shareable: { rera: true, address: true, price: true, amenities: true }, price_from: null, price_to: null, description: '', status: 'Open for sale',
});

export function ProjectFormModal({ open, onClose, project, onSaved }: { open: boolean; onClose: () => void; project?: Project | null; onSaved: (id: number) => void }) {
  const { meta, reloadMeta } = useMeta();
  const toast = useToast();
  const [f, setF] = useState(empty());
  const [amenity, setAmenity] = useState('');
  const [newMediaKind, setNewMediaKind] = useState('Brochure');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setErr(null);
    if (project) setF({ ...empty(), ...project, unit_types: project.unit_types.length ? project.unit_types : empty().unit_types, shareable: { ...empty().shareable, ...project.shareable } });
    else setF(empty());
  }, [open, project]);
  const set = <K extends keyof ReturnType<typeof empty>>(k: K, v: ReturnType<typeof empty>[K]) => setF((x) => ({ ...x, [k]: v }));
  const onlyPlots = f.property_types.length > 0 && f.property_types.every((t) => ['Plot', 'Farmhouse'].includes(t));
  const types = meta?.settings.propertyTypes || [];
  const amenityList = [...new Set([...(meta?.settings.amenities || []), ...f.amenities])];

  async function save() {
    setErr(null);
    if (!f.name.trim()) return setErr('Enter the project name');
    if (!f.property_types.length) return setErr('Pick at least one property type');
    if (!f.address?.trim() && !f.city?.trim()) return setErr('Enter the location / address');
    const body = { ...f, unit_types: f.unit_types.filter((u) => u.type.trim()), towers: onlyPlots ? null : f.towers, floors: onlyPlots ? null : f.floors, plot_sizes: onlyPlots ? f.plot_sizes : f.plot_sizes || null };
    setBusy(true);
    try {
      if (project) { await put(`/projects/${project.id}`, body); toast.success('Project updated'); onSaved(project.id); }
      else { const r = await post('/projects', body); toast.success('Project added'); onSaved(r.id); }
      reloadMeta(); onClose();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  const setUnit = (i: number, k: keyof UnitType, v: string) => set('unit_types', f.unit_types.map((u, j) => (j === i ? { ...u, [k]: v } : u)));

  return (
    <Modal open={open} onClose={onClose} title={project ? `Edit ${project.name}` : 'Add project'} size="xl"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="save" loading={busy} onClick={save}>Save project</Button></>}>
      <div className="form-grid">
        <div className="form-section">Project</div>
        <TextInput label="Project name" required placeholder="e.g. Skyline Residency" value={f.name} onChange={(e) => set('name', e.target.value)} />
        <TextInput label="Developer name" placeholder="Builder / developer" value={f.developer || ''} onChange={(e) => set('developer', e.target.value)} />
        <SelectInput label="Status" required value={f.status} options={meta?.settings.projectStatuses || []} onChange={(e) => set('status', e.target.value)} hint="Only Open for sale and Pre-launch can be mapped to leads" />
        <Field label="Property type" required span="all">
          <div className="row wrap">{types.map((t) => <Chip key={t} active={f.property_types.includes(t)} onClick={() => set('property_types', f.property_types.includes(t) ? f.property_types.filter((x) => x !== t) : [...f.property_types, t])}>{t}</Chip>)}</div>
        </Field>
        <TextInput label="RERA number" placeholder="P5180…" value={f.rera || ''} onChange={(e) => set('rera', e.target.value)} />
        <TextInput label="Possession date" type="date" value={f.possession_date || ''} onChange={(e) => set('possession_date', e.target.value)} />
        <TextInput label="Total land area" placeholder="acres / sq ft" value={f.land_area || ''} onChange={(e) => set('land_area', e.target.value)} />

        <div className="form-section">Size — fields change with property type</div>
        {onlyPlots ? <>
          <TextInput label="Total plots" type="number" min={0} value={f.total_units ?? ''} onChange={(e) => set('total_units', e.target.value === '' ? null : Number(e.target.value))} />
          <TextInput label="Plot sizes" placeholder="1,200 – 3,000 sq ft" value={f.plot_sizes || ''} onChange={(e) => set('plot_sizes', e.target.value)} />
          <TextInput label="Plot numbers" placeholder="e.g. 101–160 (add them under Units)" disabled value="" hint="Generate plot numbers from the project's Units tab" />
        </> : <>
          <TextInput label="Towers" type="number" min={0} value={f.towers ?? ''} onChange={(e) => set('towers', e.target.value === '' ? null : Number(e.target.value))} />
          <TextInput label="Floors per tower" type="number" min={0} value={f.floors ?? ''} onChange={(e) => set('floors', e.target.value === '' ? null : Number(e.target.value))} />
          <TextInput label="Total units" type="number" min={0} value={f.total_units ?? ''} onChange={(e) => set('total_units', e.target.value === '' ? null : Number(e.target.value))} />
        </>}
        <Field label="Unit types" span="all" hint="Carpet / built-up in sq ft; price as you want it shown, e.g. ₹ 85 L – 1 Cr">
          <div className="table-wrap mini-table" style={{ boxShadow: 'none' }}>
            <table className="tbl">
              <thead><tr><th>Unit type</th><th>Carpet</th><th>Built-up</th><th>Price range</th><th /></tr></thead>
              <tbody>
                {f.unit_types.map((u, i) => (
                  <tr key={i}>
                    <td><input className="input" list="unit-types" aria-label="Unit type" value={u.type} placeholder="2 BHK" onChange={(e) => setUnit(i, 'type', e.target.value)} /></td>
                    <td><input className="input" aria-label="Carpet area" value={u.carpet} placeholder="680" onChange={(e) => setUnit(i, 'carpet', e.target.value)} /></td>
                    <td><input className="input" aria-label="Built-up area" value={u.builtup} placeholder="900" onChange={(e) => setUnit(i, 'builtup', e.target.value)} /></td>
                    <td><input className="input" aria-label="Price range" value={u.price} placeholder="₹ 85 L – 1 Cr" onChange={(e) => setUnit(i, 'price', e.target.value)} /></td>
                    <td><IconButton icon="trash" label="Remove unit type" onClick={() => set('unit_types', f.unit_types.filter((_, j) => j !== i))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <datalist id="unit-types">{(meta?.settings.unitTypes || []).map((t) => <option key={t} value={t} />)}</datalist>
          </div>
          <Button size="sm" variant="ghost" icon="plus" onClick={() => set('unit_types', [...f.unit_types, { type: '', carpet: '', builtup: '', price: '' }])}>Add unit type</Button>
        </Field>
        <TextInput label="Price from (₹)" type="number" min={0} value={f.price_from ?? ''} onChange={(e) => set('price_from', e.target.value === '' ? null : Number(e.target.value))} hint={f.price_from ? inrShort(f.price_from) : undefined} />
        <TextInput label="Price to (₹)" type="number" min={0} value={f.price_to ?? ''} onChange={(e) => set('price_to', e.target.value === '' ? null : Number(e.target.value))} hint={f.price_to ? inrShort(f.price_to) : undefined} />

        <div className="form-section">Location</div>
        <TextInput label="Location / address" required span={2} placeholder="Locality, city" value={f.address || ''} onChange={(e) => set('address', e.target.value)} />
        <TextInput label="City" value={f.city || ''} onChange={(e) => set('city', e.target.value)} />
        <TextInput label="Locality" value={f.location || ''} onChange={(e) => set('location', e.target.value)} />
        <TextInput label="Google Maps location" span={2} placeholder="Paste map link" value={f.map_url || ''} onChange={(e) => set('map_url', e.target.value)} />

        <div className="form-section">Amenities</div>
        <div className="spanall col gap12">
          <div className="row wrap">{amenityList.map((a) => <Chip key={a} active={f.amenities.includes(a)} onClick={() => set('amenities', f.amenities.includes(a) ? f.amenities.filter((x) => x !== a) : [...f.amenities, a])}>{a}</Chip>)}</div>
          <div className="row" style={{ maxWidth: 420 }}>
            <input className="input" placeholder="Add another amenity" aria-label="New amenity" value={amenity} onChange={(e) => setAmenity(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && amenity.trim()) { e.preventDefault(); set('amenities', [...new Set([...f.amenities, amenity.trim()])]); setAmenity(''); } }} />
            <Button size="sm" onClick={() => { if (amenity.trim()) { set('amenities', [...new Set([...f.amenities, amenity.trim()])]); setAmenity(''); } }}>Add</Button>
          </div>
        </div>

        <div className="form-section">Media & documents · toggle = shareable with leads</div>
        <div className="spanall col gap12">
          {f.media.map((m, i) => (
            <div key={i} className="row wrap" style={{ gap: 10 }}>
              <select className="select" style={{ width: 170 }} aria-label="Document type" value={m.kind} onChange={(e) => set('media', f.media.map((x, j) => (j === i ? { ...x, kind: e.target.value } : x)))}>
                {MEDIA_KINDS.map((k) => <option key={k}>{k}</option>)}
              </select>
              <a className="file-chip grow" href={m.url} target="_blank" rel="noreferrer">{m.name}</a>
              <span className="small slate">Shareable</span>
              <Toggle label={`Shareable: ${m.name}`} checked={m.shareable} onChange={(v) => set('media', f.media.map((x, j) => (j === i ? { ...x, shareable: v } : x)))} />
              <IconButton icon="trash" label="Remove file" onClick={() => set('media', f.media.filter((_, j) => j !== i))} />
            </div>
          ))}
          <div className="grid g2" style={{ alignItems: 'end' }}>
            <SelectInput label="Add a file" value={newMediaKind} options={MEDIA_KINDS} onChange={(e) => setNewMediaKind(e.target.value)} />
            <FileDrop hint="PNG, JPG, PDF or MP4 up to 10 MB" value={null} onUploaded={(url, name) => { if (url) set('media', [...f.media, { kind: newMediaKind, name: name || url.split('/').pop()!, url, shareable: ['Brochure', 'Price list', 'Site map'].includes(newMediaKind) }]); }} />
          </div>
        </div>

        <div className="form-section">Links (website, YouTube, Instagram, Facebook…)</div>
        <div className="spanall col gap12">
          {f.links.map((l, i) => (
            <div key={i} className="row wrap" style={{ gap: 10 }}>
              <input className="input" style={{ width: 180 }} aria-label="Link label" value={l.label} placeholder="Website" onChange={(e) => set('links', f.links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <input className="input grow" style={{ minWidth: 200 }} aria-label="Link URL" value={l.url} placeholder="https://" onChange={(e) => set('links', f.links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
              <Toggle label="Shareable" checked={l.shareable !== false} onChange={(v) => set('links', f.links.map((x, j) => (j === i ? { ...x, shareable: v } : x)))} />
              <IconButton icon="trash" label="Remove link" onClick={() => set('links', f.links.filter((_, j) => j !== i))} />
            </div>
          ))}
          <div><Button size="sm" variant="ghost" icon="plus" onClick={() => set('links', [...f.links, { label: '', url: '', shareable: true }])}>Add link</Button></div>
        </div>

        <div className="form-section">Shareable details</div>
        <div className="spanall grid g2">
          {[['rera', 'RERA number'], ['address', 'Location & map'], ['price', 'Price range'], ['amenities', 'Amenities']].map(([k, label]) => (
            <ToggleRow key={k} title={label} desc="Included in Share project details" checked={f.shareable[k] !== false} onChange={(v) => set('shareable', { ...f.shareable, [k]: v })} />
          ))}
        </div>
        <TextArea label="Description" span="all" value={f.description || ''} onChange={(e) => set('description', e.target.value)} />
      </div>
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}
