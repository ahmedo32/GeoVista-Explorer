const API = 'api/geoentity';
const PROJECTION = { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' };
const wktFormat = new ol.format.WKT();

const byId = id => document.getElementById(id);
const editor = byId('editor');
const nameInput = byId('placeName');
const hint = byId('hint');
const drawButtons = { Point: byId('addPoint'), Polygon: byId('addPolygon') };

const places = new Map(); // id -> { id, name, wkt, feature (null if the WKT cannot be drawn) }
let editing = null;       // { id } for a saved place, { draft } for a shape not saved yet
let draw = null;
let filter = 'all';

function shapeStyle(feature, { dashed = false, selected = false } = {}) {
    const color = selected ? '#ea580c' : '#0f766e';
    const stroke = new ol.style.Stroke({ color, width: 2.5, lineDash: dashed ? [8, 6] : undefined });
    const fill = new ol.style.Fill({ color: selected ? 'rgba(234, 88, 12, 0.2)' : 'rgba(15, 118, 110, 0.18)' });
    const isPoint = feature.getGeometry().getType() === 'Point';
    const label = feature.get('name');

    return new ol.style.Style({
        stroke,
        fill,
        image: new ol.style.Circle({
            radius: selected ? 9 : 7,
            fill: new ol.style.Fill({ color }),
            stroke: new ol.style.Stroke({ color: '#fff', width: 3 })
        }),
        text: label ? new ol.style.Text({
            text: label,
            overflow: true, // keep names visible on areas smaller than their label
            font: '600 13px system-ui, sans-serif',
            offsetY: isPoint ? -19 : 0,
            fill: new ol.style.Fill({ color: '#0f172a' }),
            stroke: new ol.style.Stroke({ color: '#fff', width: 4 })
        }) : undefined
    });
}

const savedSource = new ol.source.Vector();
const draftSource = new ol.source.Vector();
const savedLayer = new ol.layer.Vector({
    source: savedSource,
    style: feature => shapeStyle(feature, { selected: feature.getId() === editing?.id })
});
const draftLayer = new ol.layer.Vector({
    source: draftSource,
    style: feature => shapeStyle(feature, { dashed: true, selected: true })
});

const map = new ol.Map({
    target: 'map',
    layers: [new ol.layer.Tile({ source: new ol.source.OSM() }), savedLayer, draftLayer],
    view: new ol.View({ center: ol.proj.fromLonLat([35.243322, 38.963745]), zoom: 6 }),
    interactions: ol.interaction.defaults.defaults({ doubleClickZoom: false })
});

const modify = new ol.interaction.Modify({ source: savedSource });
map.addInteraction(modify);

// ---------- Server ----------

async function request(url, method = 'GET', body) {
    let response;
    try {
        response = await fetch(url, {
            method,
            headers: body && { 'Content-Type': 'application/json' },
            body: body && JSON.stringify(body)
        });
    } catch {
        throw new Error('Could not reach the server.');
    }

    if (!response.ok) {
        const problem = await response.json().catch(() => null);
        const details = problem?.errors && Object.values(problem.errors).flat().join(' ');
        throw new Error(details || `Request failed (${response.status}).`);
    }

    return response.status === 201 || response.status === 200 ? response.json() : null;
}

function toWkt(geometry) {
    return wktFormat.writeGeometry(geometry, { ...PROJECTION, decimals: 6 });
}

function toFeature(wkt) {
    try {
        const feature = wktFormat.readFeature(wkt, PROJECTION);
        return ['Point', 'Polygon'].includes(feature.getGeometry().getType()) ? feature : null;
    } catch {
        return null;
    }
}

function upsertPlace({ id, name, wkt }) {
    const previous = places.get(id)?.feature;
    if (previous) savedSource.removeFeature(previous);

    const feature = toFeature(wkt);
    if (feature) {
        feature.setId(id);
        feature.set('name', name);
        savedSource.addFeature(feature);
    }
    places.set(id, { id, name, wkt, feature });
}

async function loadPlaces() {
    try {
        (await request(API)).forEach(upsertPlace);
    } catch (error) {
        toast(error.message, true);
    }
    renderList();
}

async function deletePlace(id) {
    const place = places.get(id);
    if (!place || !confirm(`Delete "${place.name}"?`)) return;

    try {
        await request(`${API}/${id}`, 'DELETE');
    } catch (error) {
        toast(error.message, true);
        return;
    }

    if (place.feature) savedSource.removeFeature(places.get(id).feature);
    places.delete(id);
    if (editing?.id === id) closeEditor();
    renderList();
    toast(`Deleted "${place.name}"`);
}

async function saveMovedShape(feature) {
    const place = places.get(feature.getId());
    const wkt = toWkt(feature.getGeometry());
    if (!place || wkt === toWkt(toFeature(place.wkt).getGeometry())) return;

    try {
        await request(`${API}/${place.id}`, 'PUT', { name: place.name, wkt });
        place.wkt = wkt;
        toast(`Moved "${place.name}"`);
    } catch (error) {
        upsertPlace(place); // put the shape back where the server has it
        toast(error.message, true);
    }
    renderList();
    if (editing?.id === place.id) showDetails(places.get(place.id).feature);
}

modify.on('modifyend', event => event.features.forEach(saveMovedShape));

// ---------- Drawing ----------

function startDrawing(type) {
    const alreadyActive = drawButtons[type].getAttribute('aria-pressed') === 'true';
    closeEditor();
    stopDrawing();
    if (alreadyActive) return;

    draw = new ol.interaction.Draw({ type });
    draw.on('drawend', event => {
        stopDrawing();
        draftSource.addFeature(event.feature);
        openEditor({ draft: event.feature });
    });
    map.addInteraction(draw);
    modify.setActive(false);
    drawButtons[type].setAttribute('aria-pressed', 'true');
    hint.textContent = type === 'Point'
        ? 'Click the map to place a point. Esc cancels.'
        : 'Click to add corners, then click the first one or double-click to finish. Esc cancels.';
    hint.hidden = false;
}

function stopDrawing() {
    if (draw) map.removeInteraction(draw);
    draw = null;
    modify.setActive(true);
    Object.values(drawButtons).forEach(button => button.setAttribute('aria-pressed', 'false'));
    hint.hidden = true;
}

// ---------- Editor ----------

function describe(geometry) {
    if (geometry.getType() === 'Point') {
        const [lon, lat] = ol.proj.toLonLat(geometry.getCoordinates());
        return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    }

    const area = ol.sphere.getArea(geometry);
    const size = area >= 1e6
        ? `${(area / 1e6).toLocaleString('en', { maximumFractionDigits: 1 })} km²`
        : `${Math.round(area).toLocaleString('en')} m²`;
    return `${size} · ${geometry.getCoordinates()[0].length - 1} corners`;
}

function showDetails(feature) {
    byId('editorDetails').textContent = feature ? describe(feature.getGeometry()) : 'This shape cannot be displayed.';
}

function openEditor(target) {
    if (!target.draft) draftSource.clear();
    editing = target;

    const place = places.get(target.id);
    const feature = target.draft ?? place.feature;
    const kind = feature?.getGeometry().getType() === 'Polygon' ? 'area' : 'point';

    byId('editorTitle').textContent = target.draft ? `New ${kind}` : `Edit ${kind}`;
    byId('saveButton').textContent = target.draft ? 'Save' : 'Update';
    byId('saveButton').disabled = false;
    byId('deleteButton').hidden = Boolean(target.draft);
    showDetails(feature);
    nameInput.value = place?.name ?? '';
    editor.hidden = false;
    nameInput.focus();

    savedLayer.changed();
    renderList();
}

function closeEditor() {
    editing = null;
    editor.hidden = true;
    draftSource.clear();
    savedLayer.changed();
    renderList();
}

editor.addEventListener('submit', async event => {
    event.preventDefault();
    const target = editing;
    const name = nameInput.value.trim();
    if (!name) {
        toast('Please enter a name.', true);
        return;
    }

    const wkt = target.draft ? toWkt(target.draft.getGeometry()) : places.get(target.id).wkt;
    byId('saveButton').disabled = true;
    try {
        if (target.draft) {
            upsertPlace(await request(API, 'POST', { name, wkt }));
        } else {
            await request(`${API}/${target.id}`, 'PUT', { name, wkt });
            upsertPlace({ id: target.id, name, wkt });
        }
        toast(`Saved "${name}"`);
        if (editing === target) closeEditor();
        else renderList();
    } catch (error) {
        toast(error.message, true);
        if (editing === target) byId('saveButton').disabled = false;
    }
});

byId('cancelButton').addEventListener('click', closeEditor);
byId('deleteButton').addEventListener('click', () => deletePlace(editing.id));

// ---------- Sidebar ----------

function element(tag, properties = {}, ...children) {
    const node = Object.assign(document.createElement(tag), properties);
    node.append(...children);
    return node;
}

function focusPlace(place) {
    stopDrawing();
    openEditor({ id: place.id });
    if (!place.feature) return;

    const narrow = window.matchMedia('(max-width: 700px)').matches;
    map.getView().fit(place.feature.getGeometry().getExtent(), {
        padding: narrow ? [220, 40, window.innerHeight * 0.45 + 30, 40] : [80, 360, 80, 400],
        maxZoom: 13,
        duration: 600
    });
}

function placeRow(place) {
    const type = place.feature?.getGeometry().getType();
    const main = element('button', { type: 'button', className: 'place-main' },
        element('span', { className: `marker ${type ?? 'invalid'}` }),
        element('span', { className: 'place-text' },
            element('strong', { textContent: place.name }),
            element('small', { textContent: place.feature ? describe(place.feature.getGeometry()) : 'Invalid shape' })));
    main.addEventListener('click', () => focusPlace(place));

    const remove = element('button', { type: 'button', className: 'icon-button', textContent: '✕', title: 'Delete' });
    remove.setAttribute('aria-label', `Delete ${place.name}`);
    remove.addEventListener('click', () => deletePlace(place.id));

    return element('li', { className: place.id === editing?.id ? 'place selected' : 'place' }, main, remove);
}

function renderList() {
    const query = byId('search').value.trim().toLocaleLowerCase();
    const visible = [...places.values()]
        .filter(place => place.name.toLocaleLowerCase().includes(query))
        .filter(place => filter === 'all' || place.feature?.getGeometry().getType() === filter)
        .sort((a, b) => a.name.localeCompare(b.name));

    byId('placeList').replaceChildren(...visible.map(placeRow));
    byId('emptyState').hidden = visible.length > 0;
    byId('emptyState').textContent = places.size === 0
        ? 'Nothing saved yet. Add a point or draw an area to get started.'
        : 'No matches.';
}

byId('search').addEventListener('input', renderList);

document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => {
    filter = button.dataset.filter;
    document.querySelectorAll('[data-filter]').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
    renderList();
}));

Object.entries(drawButtons).forEach(([type, button]) => button.addEventListener('click', () => startDrawing(type)));

// ---------- Map and keyboard ----------

const savedFeatureAt = pixel => map.forEachFeatureAtPixel(pixel, feature => feature,
    { layerFilter: layer => layer === savedLayer, hitTolerance: 6 });

map.on('singleclick', event => {
    // Clicks must not replace the drawing tool or an unsaved shape
    if (draw || editing?.draft) return;

    const feature = savedFeatureAt(event.pixel);
    if (feature) openEditor({ id: feature.getId() });
    else closeEditor();
});

map.on('pointermove', event => {
    if (!event.dragging) map.getTargetElement().style.cursor = draw ? 'crosshair' : savedFeatureAt(event.pixel) ? 'pointer' : '';
});

document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (draw) stopDrawing();
    else if (editing) closeEditor();
});

function toast(message, isError = false) {
    const node = element('div', { className: isError ? 'toast error' : 'toast', textContent: message });
    byId('toasts').append(node);
    setTimeout(() => node.remove(), isError ? 6000 : 2500);
}

loadPlaces();
