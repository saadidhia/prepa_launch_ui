import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Avatar, Box, Breadcrumbs, Button, Card, CardActionArea, Checkbox, Chip, CircularProgress,
  Dialog, DialogActions, DialogContent, DialogTitle, Grid, IconButton, InputAdornment, LinearProgress,
  Link, Paper, Snackbar, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  TextField, Tooltip, Typography, useMediaQuery,
} from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import FolderIcon from '@mui/icons-material/Folder';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import InsertDriveFileIcon from '@mui/icons-material/InsertDriveFile';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import CreateNewFolderOutlinedIcon from '@mui/icons-material/CreateNewFolderOutlined';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import DriveFolderUploadOutlinedIcon from '@mui/icons-material/DriveFolderUploadOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined';
import SearchIcon from '@mui/icons-material/Search';
import CloseIcon from '@mui/icons-material/Close';
import CloudUploadOutlinedIcon from '@mui/icons-material/CloudUploadOutlined';
import { Viewer, Worker, SpecialZoomLevel } from '@react-pdf-viewer/core';
import '@react-pdf-viewer/core/lib/styles/index.css';
import { useAuth } from '../context/AuthContext';
import { storageApi } from '../../apis/storageApi';
import { filesApi } from '../../apis/filesApi';

// ---------- helpers ----------

const normalizePrefix = (p) => {
  const parts = (p || '').replace(/\\/g, '/').split('/').map((s) => s.trim()).filter(Boolean);
  return parts.length ? parts.join('/') + '/' : '';
};
const folderName = (prefix) => prefix.replace(/\/$/, '').split('/').pop();
const formatSize = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`);
const formatDate = (d) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
const isPdf = (name) => name.toLowerCase().endsWith('.pdf');

// Reads dropped files and folders (several at once) recursively, keeping relative paths.
async function collectDropped(dataTransfer) {
  const entries = [...dataTransfer.items]
    .map((item) => (item.webkitGetAsEntry ? item.webkitGetAsEntry() : null))
    .filter(Boolean);
  if (!entries.length) return [...dataTransfer.files].map((f) => ({ file: f, path: f.name }));

  const out = [];
  const walk = async (entry, base) => {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej));
      out.push({ file, path: base + file.name });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      let batch;
      do {
        batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        for (const child of batch) await walk(child, `${base}${entry.name}/`);
      } while (batch.length);
    }
  };
  for (const e of entries) await walk(e, '');
  return out;
}

// ---------- PDF preview popup ----------

function PreviewDialog({ file, admin, onClose, onDelete }) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setData(null);
    setError('');
    if (!file) return undefined;
    let cancelled = false;
    filesApi.fileContent(admin, file.key)
      .then((res) => { if (!cancelled) setData(new Uint8Array(res.data)); })
      .catch(() => { if (!cancelled) setError('Could not load this file.'); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  return (
    <Dialog
      open={!!file}
      onClose={onClose}
      maxWidth={false}
      fullScreen={isMobile}
      PaperProps={{ sx: { width: isMobile ? '100%' : '90vw', height: isMobile ? '100%' : '92vh', maxWidth: 1200, borderRadius: isMobile ? 0 : 3, overflow: 'hidden' } }}
    >
      <Stack direction="row" alignItems="center" spacing={1.5} sx={{ px: 2, py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
        <Avatar variant="rounded" sx={{ bgcolor: alpha(theme.palette.error.main, 0.12), color: 'error.main', width: 36, height: 36 }}>
          <PictureAsPdfIcon fontSize="small" />
        </Avatar>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography fontWeight={600} noWrap>{file?.name}</Typography>
          <Typography variant="caption" color="text.secondary" noWrap component="div">
            /{file?.key} · {file && formatSize(file.size)}
          </Typography>
        </Box>
        <Tooltip title="Delete this file">
          <IconButton color="error" onClick={() => onDelete(file)}><DeleteOutlineIcon /></IconButton>
        </Tooltip>
        <Tooltip title="Close">
          <IconButton onClick={onClose}><CloseIcon /></IconButton>
        </Tooltip>
      </Stack>
      <DialogContent sx={{ p: 0, bgcolor: 'grey.100', display: 'flex' }}>
        {error ? (
          <Alert severity="error" sx={{ m: 'auto' }}>{error}</Alert>
        ) : !data ? (
          <CircularProgress sx={{ m: 'auto' }} />
        ) : (
          <Box sx={{ flex: 1, minHeight: 0 }}>
            <Worker workerUrl="https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.worker.min.js">
              <Viewer fileUrl={data} defaultScale={SpecialZoomLevel.PageWidth} />
            </Worker>
          </Box>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------- page ----------

export function FileManager() {
  const theme = useTheme();
  const Auth = useAuth();
  const admin = Auth.getUser();

  const [prefix, setPrefix] = useState('');
  const [listing, setListing] = useState({ folders: [], files: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState([]);
  const [editingPath, setEditingPath] = useState(false);
  const [pathInput, setPathInput] = useState('');

  const [newFoldersOpen, setNewFoldersOpen] = useState(false);
  const [newFoldersText, setNewFoldersText] = useState('');
  const [confirm, setConfirm] = useState(null); // { keys }
  const [preview, setPreview] = useState(null); // file item
  const [uploads, setUploads] = useState(null); // { total, done, current, progress }
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef(null);
  const folderInput = useRef(null);

  const load = useCallback(async (p) => {
    setLoading(true);
    setError('');
    try {
      const res = await storageApi.browse(admin, p);
      setListing({ folders: res.data.folders || [], files: res.data.files || [] });
      setSelected([]);
    } catch (e) {
      setError(e.response?.data?.message || `Could not open "/${p}"`);
      setListing({ folders: [], files: [] });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = (p) => {
    setPrefix(normalizePrefix(p));
    setFilter('');
    setEditingPath(false);
  };

  useEffect(() => { load(prefix); }, [prefix, load]);

  // folder picker needs non-standard attributes
  useEffect(() => {
    if (folderInput.current) {
      folderInput.current.setAttribute('webkitdirectory', '');
      folderInput.current.setAttribute('directory', '');
    }
  }, []);

  const crumbs = prefix.split('/').filter(Boolean);
  const q = filter.trim().toLowerCase();
  const folders = listing.folders.filter((f) => folderName(f).toLowerCase().includes(q));
  const files = listing.files.filter((f) => f.name.toLowerCase().includes(q));
  const totalSize = listing.files.reduce((s, f) => s + (f.size || 0), 0);

  // ----- actions -----

  const uploadAll = async (items) => {
    const pdfs = items.filter((i) => isPdf(i.path));
    const ignored = items.length - pdfs.length;
    if (!pdfs.length) {
      setError('No PDF files found in the selection.');
      return;
    }
    const failed = [];
    setUploads({ total: pdfs.length, done: 0, current: '', progress: 0 });
    for (let i = 0; i < pdfs.length; i++) {
      const { file, path } = pdfs[i];
      setUploads((u) => ({ ...u, current: path, progress: 0 }));
      try {
        await storageApi.uploadFile(admin, prefix, file, path, (p) => setUploads((u) => ({ ...u, progress: p })));
      } catch (e) {
        failed.push(path);
      }
      setUploads((u) => ({ ...u, done: i + 1 }));
    }
    setUploads(null);
    setToast(`Uploaded ${pdfs.length - failed.length} PDF(s)` + (ignored ? ` · ${ignored} non-PDF ignored` : ''));
    if (failed.length) setError(`Upload failed for: ${failed.join(', ')}`);
    load(prefix);
  };

  const onPickFiles = (e) => {
    const list = [...e.target.files].map((f) => ({ file: f, path: f.webkitRelativePath || f.name }));
    e.target.value = '';
    uploadAll(list);
  };

  const onDrop = async (e) => {
    e.preventDefault();
    setDragOver(false);
    if (uploads) return;
    uploadAll(await collectDropped(e.dataTransfer));
  };

  const createFolders = async () => {
    const names = newFoldersText.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
    if (!names.length) return;
    try {
      const res = await storageApi.createFolders(admin, prefix, names);
      setToast(`Created ${res.data.created.length} folder(s)`);
      setNewFoldersOpen(false);
      setNewFoldersText('');
      load(prefix);
    } catch (e) {
      setError(e.response?.data?.message || 'Could not create folders');
    }
  };

  const runDelete = async () => {
    const keys = confirm.keys;
    setConfirm(null);
    try {
      const res = await storageApi.deleteFiles(admin, keys);
      setToast(`Deleted ${res.data.deleted} file(s)`);
      if (preview && keys.includes(preview.key)) setPreview(null);
    } catch (e) {
      setError(e.response?.data?.message || 'Delete failed');
    }
    load(prefix);
  };

  const toggle = (key) => setSelected((s) => (s.includes(key) ? s.filter((k) => k !== key) : [...s, key]));
  const allSelected = files.length > 0 && files.every((f) => selected.includes(f.key));
  const someSelected = !allSelected && files.some((f) => selected.includes(f.key));

  // ----- render -----

  const sectionTitle = (text, count) => (
    <Typography variant="overline" color="text.secondary" sx={{ display: 'block', mb: 1, letterSpacing: 1 }}>
      {text} · {count}
    </Typography>
  );

  return (
    <Box sx={{ p: { xs: 1.5, md: 3 }, maxWidth: 1200, mx: 'auto' }}>
      {/* Header */}
      <Stack direction={{ xs: 'column', md: 'row' }} alignItems={{ md: 'center' }} spacing={2} sx={{ mb: 3 }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h5" fontWeight={700}>File manager</Typography>
          <Typography variant="body2" color="text.secondary">Browse the documents bucket, upload PDFs and manage folders.</Typography>
        </Box>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <Button variant="contained" startIcon={<UploadFileIcon />} disabled={!!uploads} onClick={() => fileInput.current.click()}>Upload PDFs</Button>
          <Button variant="outlined" startIcon={<DriveFolderUploadOutlinedIcon />} disabled={!!uploads} onClick={() => folderInput.current.click()}>Upload folder</Button>
          <Button variant="outlined" startIcon={<CreateNewFolderOutlinedIcon />} onClick={() => setNewFoldersOpen(true)}>New folders</Button>
        </Stack>
      </Stack>
      <input ref={fileInput} type="file" accept="application/pdf,.pdf" multiple hidden onChange={onPickFiles} />
      <input ref={folderInput} type="file" multiple hidden onChange={onPickFiles} />

      {/* Path bar */}
      <Paper variant="outlined" sx={{ px: 1, py: 0.5, mb: 2, borderRadius: 2, display: 'flex', alignItems: 'center', gap: 0.5, minHeight: 52 }}>
        <Tooltip title="Up one level">
          <span>
            <IconButton size="small" disabled={!prefix} onClick={() => open(crumbs.slice(0, -1).join('/'))}><ArrowUpwardIcon fontSize="small" /></IconButton>
          </span>
        </Tooltip>
        {editingPath ? (
          <TextField
            autoFocus size="small" fullWidth variant="standard" value={pathInput}
            placeholder="bac/math/cours/physique"
            onChange={(e) => setPathInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') open(pathInput); if (e.key === 'Escape') setEditingPath(false); }}
            onBlur={() => setEditingPath(false)}
            InputProps={{ disableUnderline: true, sx: { fontFamily: 'monospace' } }}
          />
        ) : (
          <Box sx={{ flex: 1, minWidth: 0, cursor: 'text', py: 0.75 }} onClick={() => { setPathInput(prefix); setEditingPath(true); }}>
            <Breadcrumbs maxItems={6} onClick={(e) => e.stopPropagation()} sx={{ display: 'inline-flex' }}>
              <Link component="button" underline="hover" color={crumbs.length ? 'inherit' : 'text.primary'} onClick={() => open('')}
                sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <HomeOutlinedIcon fontSize="small" /> bucket
              </Link>
              {crumbs.map((c, i) => (
                <Link key={i} component="button" underline="hover"
                  color={i === crumbs.length - 1 ? 'text.primary' : 'inherit'}
                  fontWeight={i === crumbs.length - 1 ? 600 : 400}
                  onClick={() => open(crumbs.slice(0, i + 1).join('/'))}>{c}</Link>
              ))}
            </Breadcrumbs>
          </Box>
        )}
        <Tooltip title="Type a path">
          <IconButton size="small" onMouseDown={(e) => e.preventDefault()} onClick={() => { setPathInput(prefix); setEditingPath((v) => !v); }}><EditOutlinedIcon fontSize="small" /></IconButton>
        </Tooltip>
        <Tooltip title="Copy path">
          <IconButton size="small" onClick={() => { navigator.clipboard?.writeText(prefix); setToast('Path copied'); }}><ContentCopyIcon fontSize="small" /></IconButton>
        </Tooltip>
        <Tooltip title="Refresh">
          <IconButton size="small" onClick={() => load(prefix)}><RefreshIcon fontSize="small" /></IconButton>
        </Tooltip>
      </Paper>

      {/* Search + stats + bulk actions */}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }} sx={{ mb: 2 }}>
        <TextField
          size="small" placeholder="Search in this folder" value={filter} onChange={(e) => setFilter(e.target.value)}
          sx={{ width: { sm: 320 } }}
          InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
        />
        <Stack direction="row" spacing={1}>
          <Chip size="small" icon={<FolderIcon />} label={`${listing.folders.length} folders`} />
          <Chip size="small" icon={<PictureAsPdfIcon />} label={`${listing.files.length} files · ${formatSize(totalSize)}`} />
        </Stack>
        <Box sx={{ flex: 1 }} />
        {selected.length > 0 && (
          <Button color="error" variant="contained" startIcon={<DeleteOutlineIcon />} onClick={() => setConfirm({ keys: selected })}>
            Delete {selected.length} selected
          </Button>
        )}
      </Stack>

      {error && <Alert severity="error" onClose={() => setError('')} sx={{ mb: 2 }}>{error}</Alert>}

      {uploads && (
        <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: 2 }}>
          <Stack direction="row" justifyContent="space-between" sx={{ mb: 1 }}>
            <Typography variant="body2" noWrap sx={{ minWidth: 0 }}>Uploading <b>{uploads.current}</b></Typography>
            <Typography variant="body2" color="text.secondary">{Math.min(uploads.done + 1, uploads.total)} / {uploads.total}</Typography>
          </Stack>
          <LinearProgress variant="determinate" value={((uploads.done + uploads.progress) / uploads.total) * 100} sx={{ height: 6, borderRadius: 3 }} />
        </Paper>
      )}

      {/* Content + drop zone */}
      <Box
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false); }}
        onDrop={onDrop}
        sx={{ position: 'relative', minHeight: 300 }}
      >
        {dragOver && (
          <Box sx={{
            position: 'absolute', inset: 0, zIndex: 2, borderRadius: 3, border: '2px dashed', borderColor: 'primary.main',
            bgcolor: alpha(theme.palette.primary.main, 0.06), display: 'flex', flexDirection: 'column',
            alignItems: 'center', justifyContent: 'center', pointerEvents: 'none',
          }}>
            <CloudUploadOutlinedIcon color="primary" sx={{ fontSize: 56 }} />
            <Typography color="primary" fontWeight={600}>Drop PDFs or folders to upload into /{prefix}</Typography>
          </Box>
        )}

        {loading ? (
          <Box sx={{ textAlign: 'center', py: 10 }}><CircularProgress /></Box>
        ) : !folders.length && !files.length ? (
          <Paper variant="outlined" sx={{ py: 8, px: 2, textAlign: 'center', borderRadius: 3, borderStyle: 'dashed' }}>
            <CloudUploadOutlinedIcon sx={{ fontSize: 56, color: 'text.disabled' }} />
            <Typography fontWeight={600} sx={{ mt: 1 }}>{q ? 'Nothing matches your search' : 'This folder is empty'}</Typography>
            {!q && (
              <Typography variant="body2" color="text.secondary">
                Drag & drop PDFs or folders here, or use the buttons above.
              </Typography>
            )}
          </Paper>
        ) : (
          <>
            {folders.length > 0 && (
              <Box sx={{ mb: 3 }}>
                {sectionTitle('Folders', folders.length)}
                <Grid container spacing={1.5}>
                  {folders.map((f) => (
                    <Grid item xs={6} sm={4} md={3} key={f}>
                      <Card variant="outlined" sx={{ borderRadius: 2, '&:hover': { borderColor: 'primary.main', boxShadow: 1 } }}>
                        <CardActionArea onClick={() => open(f)} sx={{ p: 1.5, display: 'flex', justifyContent: 'flex-start', gap: 1.5 }}>
                          <FolderIcon sx={{ color: '#f2b33d', fontSize: 30 }} />
                          <Typography fontWeight={500} noWrap sx={{ minWidth: 0 }}>{folderName(f)}</Typography>
                        </CardActionArea>
                      </Card>
                    </Grid>
                  ))}
                </Grid>
              </Box>
            )}

            {files.length > 0 && (
              <Box>
                {sectionTitle('Files', files.length)}
                <TableContainer component={Paper} variant="outlined" sx={{ borderRadius: 2 }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow sx={{ '& th': { fontWeight: 600, color: 'text.secondary', bgcolor: 'grey.50' } }}>
                        <TableCell padding="checkbox">
                          <Checkbox size="small" checked={allSelected} indeterminate={someSelected}
                            onChange={() => setSelected(allSelected ? [] : files.map((f) => f.key))} />
                        </TableCell>
                        <TableCell>Name</TableCell>
                        <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Size</TableCell>
                        <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Modified</TableCell>
                        <TableCell align="right">Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {files.map((f) => (
                        <TableRow key={f.key} hover selected={selected.includes(f.key)}>
                          <TableCell padding="checkbox">
                            <Checkbox size="small" checked={selected.includes(f.key)} onChange={() => toggle(f.key)} />
                          </TableCell>
                          <TableCell sx={{ maxWidth: 0, width: '100%' }}>
                            <Stack direction="row" alignItems="center" spacing={1.25}
                              sx={{ cursor: isPdf(f.name) ? 'pointer' : 'default', minWidth: 0 }}
                              onClick={() => isPdf(f.name) && setPreview(f)}>
                              {isPdf(f.name) ? <PictureAsPdfIcon color="error" fontSize="small" /> : <InsertDriveFileIcon color="action" fontSize="small" />}
                              <Typography variant="body2" noWrap sx={{ '&:hover': isPdf(f.name) ? { color: 'primary.main' } : {} }}>{f.name}</Typography>
                            </Stack>
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap', color: 'text.secondary', display: { xs: 'none', sm: 'table-cell' } }}>{formatSize(f.size)}</TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap', color: 'text.secondary', display: { xs: 'none', md: 'table-cell' } }}>{formatDate(f.lastModified)}</TableCell>
                          <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                            {isPdf(f.name) && (
                              <Tooltip title="Preview"><IconButton size="small" onClick={() => setPreview(f)}><VisibilityOutlinedIcon fontSize="small" /></IconButton></Tooltip>
                            )}
                            <Tooltip title="Delete"><IconButton size="small" color="error" onClick={() => setConfirm({ keys: [f.key] })}><DeleteOutlineIcon fontSize="small" /></IconButton></Tooltip>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </Box>
            )}
          </>
        )}
      </Box>

      {/* PDF preview popup */}
      <PreviewDialog file={preview} admin={admin} onClose={() => setPreview(null)} onDelete={(f) => setConfirm({ keys: [f.key] })} />

      {/* Create several folders at once */}
      <Dialog open={newFoldersOpen} onClose={() => setNewFoldersOpen(false)} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle>New folders</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Created inside <b>/{prefix}</b>. One folder per line (or comma separated). Nested paths work, e.g. <code>series/chimie</code>.
          </Typography>
          <TextField autoFocus multiline minRows={5} fullWidth value={newFoldersText}
            placeholder={'physique\nmath\nseries/chimie'}
            onChange={(e) => setNewFoldersText(e.target.value)} />
          <Stack direction="row" flexWrap="wrap" useFlexGap spacing={0.75} sx={{ mt: 1.5 }}>
            {newFoldersText.split(/[\n,]/).map((s) => s.trim()).filter(Boolean).map((s, i) => (
              <Chip key={i} size="small" icon={<FolderIcon />} label={`/${prefix}${normalizePrefix(s).toLowerCase()}`} />
            ))}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setNewFoldersOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={createFolders} disabled={!newFoldersText.trim()}>Create</Button>
        </DialogActions>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={!!confirm} onClose={() => setConfirm(null)} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle>Delete {confirm?.keys.length} file(s)?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>This cannot be undone.</Typography>
          <Box sx={{ maxHeight: 220, overflow: 'auto', bgcolor: 'grey.50', borderRadius: 1, p: 1 }}>
            {confirm?.keys.map((k) => (
              <Typography key={k} variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>{k.split('/').pop()}</Typography>
            ))}
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirm(null)}>Cancel</Button>
          <Button color="error" variant="contained" onClick={runDelete}>Delete</Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!toast} autoHideDuration={3000} onClose={() => setToast('')} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity="success" variant="filled" onClose={() => setToast('')}>{toast}</Alert>
      </Snackbar>
    </Box>
  );
}
