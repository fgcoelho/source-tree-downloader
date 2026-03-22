const state = {
  resources: [],
  visibleResources: [],
  selectedTypes: new Set(),
  selectedUrls: new Set(),
  tree: null,
  treeNodes: new Map(),
  openFolders: null,
  searchQuery: ""
};

const elements = {
  refresh: document.getElementById("refresh"),
  download: document.getElementById("download"),
  selectAllTypes: document.getElementById("select-all-types"),
  clearTypes: document.getElementById("clear-types"),
  search: document.getElementById("search"),
  typeFilters: document.getElementById("type-filters"),
  showRows: document.getElementById("show-rows"),
  status: document.getElementById("status"),
  progressBar: document.getElementById("progress-bar"),
  progressLabel: document.getElementById("progress-label"),
  resourcesTree: document.getElementById("resources-tree"),
  resourcesRows: document.getElementById("resources-rows"),
  resourceRows: document.getElementById("resource-rows"),
  count: document.getElementById("count")
};

const SOURCE_EXTENSIONS = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".jsx",
  ".ts",
  ".tsx",
  ".css",
  ".scss",
  ".sass",
  ".less",
  ".html",
  ".htm",
  ".json",
  ".map",
  ".vue",
  ".svelte"
]);

const VIRTUAL_PROTOCOLS = ["webpack://", "ng://", "vite://"];
const SOURCE_MAP_PATTERN = /[#@]\s*sourceMappingURL=([^\s]+)/g;
const textEncoder = new TextEncoder();

function setStatus(message) {
  elements.status.textContent = message;
}

function setProgress(value, max, label) {
  elements.progressBar.max = Math.max(max, 1);
  elements.progressBar.value = Math.min(value, Math.max(max, 1));
  elements.progressLabel.textContent = label;
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sanitizeSegment(value) {
  return value
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, " ")
    .trim() || "unnamed";
}

function extensionFromPath(value) {
  const match = value.match(/(\.[a-z0-9]+)$/i);
  return match ? match[1].toLowerCase() : "";
}

function isVirtualUrl(url) {
  return VIRTUAL_PROTOCOLS.some((protocol) => url.startsWith(protocol));
}

function resourceTypeFromUrl(url) {
  const cleanUrl = url.split("#")[0].split("?")[0];
  return extensionFromPath(cleanUrl) || (isVirtualUrl(url) ? "virtual" : "other");
}

function resourceTypeFromFilename(filename, url) {
  return extensionFromPath(filename) || resourceTypeFromUrl(url);
}

function isSourceLike(url) {
  if (isVirtualUrl(url)) {
    return true;
  }

  const cleanUrl = url.split("#")[0].split("?")[0];
  return SOURCE_EXTENSIONS.has(extensionFromPath(cleanUrl));
}

function buildFilename(url) {
  if (isVirtualUrl(url)) {
    const protocol = url.slice(0, url.indexOf("://"));
    const remainder = url.slice(url.indexOf("://") + 3);
    const segments = remainder.split("/").filter(Boolean).map(sanitizeSegment);
    return ["virtual", protocol, ...segments].join("/");
  }

  if (url.startsWith("http://") || url.startsWith("https://")) {
    const parsed = new URL(url);
    const parts = parsed.pathname.split("/").filter(Boolean).map(sanitizeSegment);
    let filename = parts.pop() || "index";

    if (!extensionFromPath(filename)) {
      filename += ".txt";
    }

    const query = parsed.search ? `__${sanitizeSegment(parsed.search.slice(1))}` : "";
    const target = query ? filename.replace(/(\.[^.]+)?$/, `${query}$1`) : filename;
    return ["network", sanitizeSegment(parsed.hostname), ...parts, target].join("/");
  }

  return ["misc", sanitizeSegment(url)].join("/");
}

function sortResources(resources) {
  return [...resources].sort((left, right) => left.url.localeCompare(right.url));
}

function typeSortValue(type) {
  return type.startsWith(".") ? `0-${type}` : `1-${type}`;
}

function allAvailableTypes() {
  return [...new Set(state.resources.map((resource) => resource.type))]
    .sort((left, right) => typeSortValue(left).localeCompare(typeSortValue(right)));
}

function baseResourcesForTypeFilter() {
  return state.resources;
}

function matchesSearch(resource) {
  if (!state.searchQuery) {
    return true;
  }

  const haystack = [resource.filename, resource.url, resource.type, resource.origin]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();

  return haystack.includes(state.searchQuery);
}

function syncSelectedTypes() {
  const available = new Set(allAvailableTypes());
  const kept = [...state.selectedTypes].filter((type) => available.has(type));
  state.selectedTypes = new Set(kept.length ? kept : available);
}

function syncSelectedUrls() {
  const available = new Set(state.resources.map((resource) => resource.url));
  const kept = [...state.selectedUrls].filter((url) => available.has(url));
  state.selectedUrls = new Set(kept.length ? kept : available);
}

function renderTypeFilters() {
  const types = allAvailableTypes();
  elements.typeFilters.innerHTML = types.map((type) => {
    const checked = state.selectedTypes.has(type) ? "checked" : "";
    return `
      <label class="type-chip">
        <input type="checkbox" data-type="${escapeHtml(type)}" ${checked}>
        <code>${escapeHtml(type)}</code>
      </label>
    `;
  }).join("") || '<span class="muted">No types available.</span>';
}

function createFolderNode(name, key) {
  return {
    kind: "folder",
    name,
    key,
    children: [],
    childMap: new Map(),
    urls: []
  };
}

function createFileNode(name, key, resource) {
  return {
    kind: "file",
    name,
    key,
    resource
  };
}

function buildTree(resources) {
  const root = createFolderNode("root", "root");
  const treeNodes = new Map([[root.key, root]]);

  for (const resource of resources) {
    const segments = resource.filename.split("/").filter(Boolean);
    let current = root;
    current.urls.push(resource.url);
    let prefix = root.key;

    segments.forEach((segment, index) => {
      const isFile = index === segments.length - 1;
      const key = `${prefix}/${segment}`;

      if (isFile) {
        const fileNode = createFileNode(segment, key, resource);
        current.children.push(fileNode);
        treeNodes.set(key, fileNode);
        return;
      }

      let folder = current.childMap.get(segment);
      if (!folder) {
        folder = createFolderNode(segment, key);
        current.childMap.set(segment, folder);
        current.children.push(folder);
        treeNodes.set(key, folder);
      }

      folder.urls.push(resource.url);
      current = folder;
      prefix = key;
    });
  }

  const sortNode = (node) => {
    if (node.kind !== "folder") {
      return;
    }

    node.children.sort((left, right) => {
      if (left.kind !== right.kind) {
        return left.kind === "folder" ? -1 : 1;
      }

      return left.name.localeCompare(right.name);
    });

    node.children.forEach(sortNode);
  };

  sortNode(root);
  state.treeNodes = treeNodes;
  return root;
}

function folderSelectionState(node) {
  const total = node.urls.length;
  const selected = node.urls.filter((url) => state.selectedUrls.has(url)).length;

  return {
    checked: total > 0 && selected === total,
    indeterminate: selected > 0 && selected < total,
    total
  };
}

function rememberOpenFolders() {
  if (!elements.resourcesTree.children.length) {
    return;
  }

  state.openFolders = new Set(
    [...elements.resourcesTree.querySelectorAll("details[data-node-key][open]")]
      .map((details) => details.dataset.nodeKey)
      .filter(Boolean)
  );
}

function isFolderOpen(node) {
  return state.openFolders === null || state.openFolders.has(node.key);
}

function renderTreeNode(node) {
  if (node.kind === "file") {
    const checked = state.selectedUrls.has(node.resource.url) ? "checked" : "";
    return `
      <li class="tree-node">
        <div class="tree-line">
          <span class="tree-toggle"></span>
          <input type="checkbox" data-node-key="${escapeHtml(node.key)}" data-kind="file" ${checked}>
          <span class="tree-label">${escapeHtml(node.name)}</span>
          <code class="tree-badge">${escapeHtml(node.resource.type)}</code>
          <span class="tree-meta">${escapeHtml(node.resource.origin)}</span>
          <code class="tree-url">${escapeHtml(node.resource.url)}</code>
        </div>
      </li>
    `;
  }

  const selection = folderSelectionState(node);
  const checked = selection.checked ? "checked" : "";
  const indeterminate = selection.indeterminate ? "true" : "false";
  const children = node.children.map((child) => renderTreeNode(child)).join("");
  const open = isFolderOpen(node) ? "open" : "";

  return `
    <li class="tree-node">
      <details class="tree-folder" data-node-key="${escapeHtml(node.key)}" ${open}>
        <summary class="tree-line">
          <span class="tree-toggle">▾</span>
          <input type="checkbox" data-node-key="${escapeHtml(node.key)}" data-kind="folder" data-indeterminate="${indeterminate}" ${checked}>
          <span class="tree-label">${escapeHtml(node.name)}</span>
          <span class="tree-meta">${selection.total} files</span>
        </summary>
        <ul class="tree-children">${children}</ul>
      </details>
    </li>
  `;
}

function renderResources() {
  rememberOpenFolders();
  state.visibleResources = baseResourcesForTypeFilter().filter((resource) => {
    return state.selectedTypes.has(resource.type) && matchesSearch(resource);
  });

  state.tree = buildTree(state.visibleResources);

  if (!state.visibleResources.length) {
    elements.resourcesTree.innerHTML = '<div class="empty-state">No resources found for the current filters.</div>';
    elements.resourceRows.innerHTML = '<tr><td colspan="4" class="muted">No resources found for the current filters.</td></tr>';
    elements.count.textContent = "0 resources";
    setProgress(0, 1, "Idle");
    return;
  }

  elements.resourcesTree.innerHTML = `<ul class="tree-root">${state.tree.children.map((child) => renderTreeNode(child)).join("")}</ul>`;
  for (const input of elements.resourcesTree.querySelectorAll("input[data-indeterminate='true']")) {
    input.indeterminate = true;
  }

  const selectedVisible = state.visibleResources.filter((resource) => state.selectedUrls.has(resource.url)).length;
  elements.count.textContent = `${state.visibleResources.length} shown, ${selectedVisible} checked`;

  elements.resourceRows.innerHTML = state.visibleResources.map((resource) => {
    const checked = state.selectedUrls.has(resource.url) ? "checked" : "";
    return `
      <tr>
        <td><input type="checkbox" data-url="${escapeHtml(resource.url)}" ${checked}></td>
        <td><code>${escapeHtml(resource.type)}</code></td>
        <td class="row-path"><code>${escapeHtml(resource.filename)}</code></td>
        <td><code>${escapeHtml(resource.url)}</code></td>
      </tr>
    `;
  }).join("");

  const showRows = elements.showRows.checked;
  elements.resourcesRows.classList.toggle("hidden", !showRows);
  elements.resourcesTree.classList.toggle("hidden", showRows);
}

function getResources() {
  return new Promise((resolve, reject) => {
    chrome.devtools.inspectedWindow.getResources((resources) => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }

      resolve(resources);
    });
  });
}

function evalInPage(expression) {
  return new Promise((resolve, reject) => {
    chrome.devtools.inspectedWindow.eval(expression, (result, exceptionInfo) => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }

      if (exceptionInfo?.isException) {
        reject(new Error(exceptionInfo.value || "Failed to evaluate in page"));
        return;
      }

      resolve(result);
    });
  });
}

function getContent(resource) {
  return new Promise((resolve, reject) => {
    resource.getContent((content, encoding) => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }

      if (typeof content !== "string") {
        reject(new Error("No content returned"));
        return;
      }

      resolve({ content, encoding: encoding || "" });
    });
  });
}

function base64ToBytes(value) {
  const decoded = atob(value);
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index += 1) {
    bytes[index] = decoded.charCodeAt(index);
  }
  return bytes;
}

function stringToBytes(value) {
  return textEncoder.encode(value);
}

function decodeTextContent(content, encoding) {
  if (encoding === "base64") {
    return new TextDecoder().decode(base64ToBytes(content));
  }

  return content;
}

function mergeResource(resourceMap, input) {
  if (!input?.url) {
    return;
  }

  const previous = resourceMap.get(input.url) || {};
  const resource = {
    ...previous,
    ...input,
    filename: buildFilename(input.url),
    sourceLike: isSourceLike(input.url),
    origin: input.origin || previous.origin || "devtools"
  };

  resource.type = resourceTypeFromFilename(resource.filename, input.url);

  resourceMap.set(input.url, resource);
}

function extractSourceMapReference(content) {
  let match;
  let lastMatch = null;

  while ((match = SOURCE_MAP_PATTERN.exec(content)) !== null) {
    lastMatch = match[1];
  }

  SOURCE_MAP_PATTERN.lastIndex = 0;
  return lastMatch;
}

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }

  return response.text();
}

function parseDataUrlMap(reference) {
  const commaIndex = reference.indexOf(",");
  if (commaIndex < 0) {
    throw new Error("Invalid data URL source map");
  }

  const meta = reference.slice(5, commaIndex);
  const data = reference.slice(commaIndex + 1);
  return meta.includes(";base64") ? atob(data) : decodeURIComponent(data);
}

async function loadSourceMap(reference, assetUrl) {
  const mapText = reference.startsWith("data:")
    ? parseDataUrlMap(reference)
    : await fetchText(new URL(reference, assetUrl).href);

  return JSON.parse(mapText);
}

function normalizePathSegments(segments) {
  const output = [];
  for (const segment of segments) {
    if (!segment || segment === ".") {
      continue;
    }

    if (segment === "..") {
      output.pop();
      continue;
    }

    output.push(segment);
  }

  return output;
}

function combineVirtualUrl(root, source) {
  const schemeIndex = root.indexOf("://");
  const protocol = root.slice(0, schemeIndex);
  const rootPath = root.slice(schemeIndex + 3);
  const rootSegments = rootPath.split("/");
  if (root.endsWith("/")) {
    rootSegments.pop();
  }

  const sourceSegments = source.split("/");
  const combined = normalizePathSegments([...rootSegments, ...sourceSegments]);
  return `${protocol}://${combined.join("/")}`;
}

function resolveSourceUrl(source, sourceRoot, assetUrl) {
  if (!source) {
    return "";
  }

  if (/^[a-z]+:\/\//i.test(source) || source.startsWith("data:")) {
    return source;
  }

  if (sourceRoot && isVirtualUrl(sourceRoot)) {
    return combineVirtualUrl(sourceRoot, source);
  }

  if (isVirtualUrl(source)) {
    return source;
  }

  if (sourceRoot) {
    try {
      return new URL(source, new URL(sourceRoot, assetUrl)).href;
    } catch (_error) {
      return source;
    }
  }

  try {
    return new URL(source, assetUrl).href;
  } catch (_error) {
    return source;
  }
}

async function readAssetText(resourceMap, url) {
  const existing = resourceMap.get(url);
  if (typeof existing?.content === "string") {
    return existing.content;
  }

  if (existing?.handle) {
    try {
      const { content, encoding } = await getContent(existing.handle);
      const decoded = decodeTextContent(content, encoding);
      existing.content = decoded;
      return decoded;
    } catch (_error) {
      return fetchText(url);
    }
  }

  return fetchText(url);
}

async function resourceBytes(resource) {
  if (typeof resource.content === "string") {
    return resource.encoding === "base64"
      ? base64ToBytes(resource.content)
      : stringToBytes(resource.content);
  }

  if (!resource.handle) {
    throw new Error("Resource content unavailable");
  }

  const { content, encoding } = await getContent(resource.handle);
  return encoding === "base64" ? base64ToBytes(content) : stringToBytes(content);
}

function zipInput(resources, failures) {
  const entries = {};

  for (const resource of resources) {
    if (resource.bytes) {
      entries[resource.filename] = [resource.bytes, { level: 0 }];
    }
  }

  if (failures.length) {
    entries["__download-errors.txt"] = [stringToBytes(failures.join("\n")), { level: 0 }];
  }

  return entries;
}

function defaultZipName(label) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `devtools-sources-${sanitizeSegment(label)}-${stamp}.zip`;
}

async function createZipBlob(resources) {
  const failures = [];
  setProgress(0, resources.length, `Preparing 0/${resources.length}`);

  for (let index = 0; index < resources.length; index += 1) {
    const resource = resources[index];
    setStatus(`Preparing ZIP ${index + 1}/${resources.length}: ${resource.url}`);
    setProgress(index, resources.length, `Reading ${index}/${resources.length}`);

    try {
      resource.bytes = await resourceBytes(resource);
    } catch (error) {
      failures.push(`${resource.url} :: ${error.message}`);
    }

    if ((index + 1) % 25 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  setProgress(resources.length, resources.length, `Packing ${resources.length} files`);
  const zipped = window.fflate.zipSync(zipInput(resources, failures), {
    level: 0
  });

  setProgress(resources.length, resources.length, `Packed ${resources.length} files`);

  return {
    blob: new Blob([zipped], { type: "application/zip" }),
    failures
  };
}

async function collectPageAssetUrls() {
  const expression = `(() => {
    const urls = new Set();
    for (const entry of performance.getEntriesByType("resource")) {
      if (entry && entry.name) urls.add(entry.name);
    }
    for (const script of document.scripts) {
      if (script.src) urls.add(script.src);
    }
    for (const node of document.querySelectorAll('link[href]')) {
      if (node.href) urls.add(node.href);
    }
    return Array.from(urls);
  })()`;

  try {
    const result = await evalInPage(expression);
    return Array.isArray(result) ? result : [];
  } catch (_error) {
    return [];
  }
}

async function enrichFromSourceMaps(resourceMap, candidateUrls) {
  const assets = [...new Set(candidateUrls)]
    .filter((url) => url.startsWith("http://") || url.startsWith("https://"))
    .filter((url) => {
      const extension = extensionFromPath(url.split("#")[0].split("?")[0]);
      return extension === ".js" || extension === ".mjs" || extension === ".cjs" || extension === ".css";
    });

  for (const assetUrl of assets) {
    try {
      const assetText = await readAssetText(resourceMap, assetUrl);
      const sourceMapReference = extractSourceMapReference(assetText);
      if (!sourceMapReference) {
        continue;
      }

      const sourceMap = await loadSourceMap(sourceMapReference, assetUrl);
      if (!Array.isArray(sourceMap.sources)) {
        continue;
      }

      sourceMap.sources.forEach((source, index) => {
        const resolvedUrl = resolveSourceUrl(source, sourceMap.sourceRoot || "", assetUrl);
        mergeResource(resourceMap, {
          url: resolvedUrl,
          content: Array.isArray(sourceMap.sourcesContent) ? sourceMap.sourcesContent[index] : undefined,
          origin: `sourcemap:${assetUrl}`
        });
      });
    } catch (error) {
      console.warn("Source map parse failed", assetUrl, error);
    }
  }
}

async function downloadZip(resources, label) {
  setStatus(`Building ZIP for ${resources.length} resources...`);
  if (!resources.length) {
    setStatus(`No resources selected for ${label}.`);
    setProgress(0, 1, "Idle");
    return;
  }

  if (!window.fflate?.zipSync) {
    setStatus("ZIP library failed to load.");
    setProgress(0, 1, "ZIP unavailable");
    return;
  }

  const { blob, failures } = await createZipBlob(resources);
  const blobUrl = URL.createObjectURL(blob);

  try {
    await chrome.downloads.download({
      url: blobUrl,
      filename: defaultZipName(label),
      conflictAction: "uniquify",
      saveAs: false
    });
  } finally {
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  }

  setStatus(`ZIP ready: ${resources.length - failures.length} files added${failures.length ? `, ${failures.length} failed` : ""}.`);
  setProgress(resources.length, resources.length, `Done: ${resources.length - failures.length} ok${failures.length ? `, ${failures.length} failed` : ""}`);
}

function selectedResources() {
  return state.visibleResources.filter((resource) => state.selectedUrls.has(resource.url));
}

async function refreshResources() {
  setStatus("Reading DevTools resources and source maps...");
  setProgress(0, 1, "Loading resources");

  try {
    const [rawResources, pageAssetUrls] = await Promise.all([
      getResources(),
      collectPageAssetUrls()
    ]);

    const resourceMap = new Map();
    for (const handle of rawResources) {
      mergeResource(resourceMap, {
        url: handle.url,
        handle,
        origin: "devtools"
      });
    }

    await enrichFromSourceMaps(resourceMap, [
      ...rawResources.map((resource) => resource.url),
      ...pageAssetUrls
    ]);

    state.resources = sortResources([...resourceMap.values()]);
    syncSelectedTypes();
    syncSelectedUrls();
    renderTypeFilters();
    renderResources();
    setStatus(`Loaded ${state.resources.length} resources (${rawResources.length} DevTools, ${state.resources.length - rawResources.length} source-mapped extras).`);
    setProgress(0, 1, "Idle");
  } catch (error) {
    setStatus(`Failed to read resources: ${error.message}`);
    setProgress(0, 1, "Load failed");
  }
}

elements.refresh.addEventListener("click", () => {
  refreshResources();
});

elements.showRows.addEventListener("change", () => {
  syncSelectedTypes();
  renderTypeFilters();
  renderResources();
});

elements.selectAllTypes.addEventListener("click", () => {
  state.selectedTypes = new Set(allAvailableTypes());
  renderTypeFilters();
  renderResources();
});

elements.clearTypes.addEventListener("click", () => {
  state.selectedTypes = new Set();
  renderTypeFilters();
  renderResources();
});

elements.typeFilters.addEventListener("change", (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.type !== "checkbox") {
    return;
  }

  const { type } = input.dataset;
  if (!type) {
    return;
  }

  if (input.checked) {
    state.selectedTypes.add(type);
  } else {
    state.selectedTypes.delete(type);
  }

  renderResources();
});

elements.search.addEventListener("input", (event) => {
  state.searchQuery = event.target.value.trim().toLowerCase();
  renderResources();
});

elements.resourcesTree.addEventListener("change", (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.type !== "checkbox") {
    return;
  }

  const nodeKey = input.dataset.nodeKey;
  const kind = input.dataset.kind;
  if (!nodeKey || !kind) {
    return;
  }

  const node = state.treeNodes.get(nodeKey);
  if (!node) {
    return;
  }

  if (kind === "file") {
    const resourceUrl = node.resource.url;
    if (input.checked) {
      state.selectedUrls.add(resourceUrl);
    } else {
      state.selectedUrls.delete(resourceUrl);
    }
  } else {
    for (const url of node.urls) {
      if (input.checked) {
        state.selectedUrls.add(url);
      } else {
        state.selectedUrls.delete(url);
      }
    }
  }

  renderResources();
});

elements.resourceRows.addEventListener("change", (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.type !== "checkbox") {
    return;
  }

  const url = input.dataset.url;
  if (!url) {
    return;
  }

  if (input.checked) {
    state.selectedUrls.add(url);
  } else {
    state.selectedUrls.delete(url);
  }

  renderResources();
});

elements.resourcesTree.addEventListener("toggle", (event) => {
  const details = event.target;
  if (!(details instanceof HTMLDetailsElement)) {
    return;
  }

  if (state.openFolders === null) {
    state.openFolders = new Set();
  }

  const nodeKey = details.dataset.nodeKey;
  if (!nodeKey) {
    return;
  }

  if (details.open) {
    state.openFolders.add(nodeKey);
  } else {
    state.openFolders.delete(nodeKey);
  }
});

elements.download.addEventListener("click", () => {
  downloadZip(selectedResources(), "selection");
});

refreshResources();
