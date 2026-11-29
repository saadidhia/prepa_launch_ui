import React, { useEffect, useState } from "react";
import {
    Dialog, DialogTitle, DialogContent, DialogActions, Button, Table, TableHead, TableBody, TableRow,
    TableCell, TableContainer, CircularProgress, Typography, Box, Chip, IconButton,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import { adminApi } from "../../apis/adminApi";

function formatDate(value) {
    if (!value) return '—';
    const d = new Date(value);
    return isNaN(d) ? String(value) : d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

function formatDuration(seconds) {
    const s = Number(seconds) || 0;
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

const yesNo = v => (v ? <Chip size="small" label="Yes" color="success" variant="outlined" /> : 'No');
const text = v => (v === null || v === undefined || v === '' ? '—' : String(v));
const longText = v => (
    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxWidth: 420 }}>
        {text(v)}
    </Typography>
);
// PDF keys are storage paths: show the file name, keep the full path in the tooltip
const fileName = v => (v ? <span title={v}>{decodeURIComponent(String(v).split('/').pop())}</span> : '—');

// One entry per clickable counter of the activity table. `field` = key in the API row.
export const ACTIVITY_DETAILS = {
    studySessions: {
        title: 'Study sessions',
        columns: [
            { field: 'start_at', label: 'Start', render: formatDate },
            { field: 'stop_at', label: 'Stop', render: formatDate },
            { field: 'elapsed_seconds', label: 'Duration', render: formatDuration },
            { field: 'subject', label: 'Subject', render: text },
            { field: 'description', label: 'Description', render: longText },
            { field: 'camera_control_enabled', label: 'Camera', render: yesNo },
            { field: 'running', label: 'Running', render: yesNo },
        ],
    },
    quizAttempts: {
        title: 'Quiz attempts',
        columns: [
            { field: 'created_at', label: 'Date', render: formatDate },
            { field: 'course_name', label: 'Course', render: text },
            { field: 'subject', label: 'Subject', render: text },
            { field: 'level', label: 'Level', render: text },
            { field: 'score', label: 'Score', render: (v, r) => `${v ?? 0} / ${r.total_questions ?? 0}` },
            { field: 'timer_enabled', label: 'Timer', render: yesNo },
        ],
    },
    pdfsOpened: {
        title: 'PDFs opened',
        columns: [
            { field: 'pdf_key', label: 'PDF', render: fileName },
            { field: 'completed', label: 'Completed', render: yesNo },
            { field: 'in_progress', label: 'In progress', render: yesNo },
            { field: 'created_at', label: 'First opened', render: formatDate },
            { field: 'updated_at', label: 'Last update', render: formatDate },
        ],
    },
    messagesSent: {
        title: 'Messages sent',
        columns: [
            { field: 'created_at', label: 'Date', render: formatDate },
            { field: 'content', label: 'Message', render: longText },
            { field: 'is_read', label: 'Read by admin', render: yesNo },
        ],
    },
    agendaItems: {
        title: 'Agenda items',
        columns: [
            { field: 'title', label: 'Title', render: text },
            { field: 'description', label: 'Description', render: longText },
            { field: 'agenda_type', label: 'Type', render: text },
            { field: 'priority', label: 'Priority', render: text },
            { field: 'subject', label: 'Subject', render: text },
            { field: 'event_time', label: 'Event time', render: formatDate },
            { field: 'time_should_spent', label: 'Planned (h)', render: text },
            { field: 'already_spent', label: 'Spent (h)', render: text },
            { field: 'created_at', label: 'Created', render: formatDate },
        ],
    },
    cards: {
        title: 'Cards',
        columns: [
            { field: 'title', label: 'Title', render: text },
            { field: 'note', label: 'Note', render: longText },
            { field: 'context', label: 'Context', render: text },
            { field: 'subject', label: 'Subject', render: text },
            { field: 'status', label: 'Status', render: text },
            { field: 'agenda_title', label: 'Agenda', render: text },
            { field: 'created_time', label: 'Created', render: formatDate },
            { field: 'updated_time', label: 'Updated', render: formatDate },
        ],
    },
};

export function UserActivityDetailsDialog({ admin, user, type, onClose }) {
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const config = type ? ACTIVITY_DETAILS[type] : null;

    useEffect(() => {
        if (!user || !type) return;
        let cancelled = false;
        setLoading(true);
        setError(null);
        setRows([]);
        adminApi.getUserActivityDetails(admin, user.userId, type)
            .then(res => { if (!cancelled) setRows(res.data || []); })
            .catch(err => {
                console.error('Error fetching activity details', err);
                if (!cancelled) setError('Could not load details.');
            })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, type]);

    return (
        <Dialog open={Boolean(user && config)} onClose={onClose} maxWidth="lg" fullWidth>
            {config && user && (
                <>
                    <DialogTitle sx={{ pr: 6 }}>
                        {config.title} — {user.name || user.username}
                        <Typography variant="body2" color="text.secondary">
                            {user.username} · {user.email}
                        </Typography>
                        <IconButton onClick={onClose} sx={{ position: 'absolute', right: 8, top: 8 }}>
                            <CloseIcon />
                        </IconButton>
                    </DialogTitle>
                    <DialogContent dividers>
                        {loading ? (
                            <Box p={4} textAlign="center"><CircularProgress /></Box>
                        ) : error ? (
                            <Typography color="error">{error}</Typography>
                        ) : rows.length === 0 ? (
                            <Typography color="text.secondary">Nothing found.</Typography>
                        ) : (
                            <TableContainer>
                                <Table size="small" stickyHeader>
                                    <TableHead>
                                        <TableRow>
                                            {config.columns.map(c => (
                                                <TableCell key={c.field} sx={{ whiteSpace: 'nowrap', fontWeight: 600 }}>{c.label}</TableCell>
                                            ))}
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {rows.map((r, i) => (
                                            <TableRow key={i} hover>
                                                {config.columns.map(c => (
                                                    <TableCell key={c.field} sx={{ verticalAlign: 'top' }}>{c.render(r[c.field], r)}</TableCell>
                                                ))}
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </TableContainer>
                        )}
                    </DialogContent>
                    <DialogActions>
                        <Typography variant="caption" color="text.secondary" sx={{ flex: 1, pl: 2 }}>
                            {!loading && !error && `${rows.length} item(s)`}{rows.length >= 500 && ' (latest 500 shown)'}
                        </Typography>
                        <Button onClick={onClose}>Close</Button>
                    </DialogActions>
                </>
            )}
        </Dialog>
    );
}
