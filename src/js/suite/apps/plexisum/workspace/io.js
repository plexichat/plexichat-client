
import {
    createSumSnapshot,
    deleteSumWorkbook,
    downloadSumWorkbookFile,
    exportSumCsv,
    exportSumXlsx,
    getSumWorkbook,
    importSumCsv,
    importSumXlsx,
    listSumSnapshots,
    uploadSumWorkbookFile,
} from '../../../../api/sum.js';

export function installIo(ctx) {
        const { onBack, state, api } = ctx;

    async function exportCsv() {
        api.setBusy(true, 'Exporting CSV...');
        const result = await exportSumCsv(state.workbookId, state.activeSheetId);
        api.setBusy(false);
        if (result?.error) {
            api.setStatus(result.error.message || 'Could not export CSV', 'error');
            window.showToast(`Could not export CSV: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        const blob = new Blob([result.content || ''], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = result.filename || `sheet-${state.activeSheetId}.csv`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
        api.setStatus('CSV exported', 'success');
        window.showToast('CSV exported', 'success');
    }

    async function importCsv() {
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = '.csv,text/csv';
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            api.setBusy(true, 'Importing CSV...');
            try {
                const content = await file.text();
                let result = await importSumCsv(
                    state.workbookId,
                    state.activeSheetId,
                    content,
                    state.revision,
                );
                if (result?.error && result.error.code === 409) {
                    const fresh = await getSumWorkbook(state.workbookId);
                    if (!fresh?.error) {
                        state.revision = Number(fresh.current_revision) || state.revision;
                        result = await importSumCsv(
                            state.workbookId,
                            state.activeSheetId,
                            content,
                            state.revision,
                        );
                    }
                }
                if (result?.error) {
                    api.setStatus(result.error.message || 'Could not import CSV', 'error');
                    window.showToast(`Could not import CSV: ${result.error.message || 'request failed'}`, 'error');
                    if (Number(result.error.code) === 409) {
                        api.surfaceConflict('The CSV import conflicted with another editor\u2019s changes and was not applied. Reload the server copy and try again.');
                    }
                    return;
                }
                state.revision = Number(result.revision) || state.revision;
                window.showToast(`Imported ${result.cells || 0} cells`, 'success');
                await api.loadViewport();
            } catch (error) {
                api.setStatus(error.message || 'Could not import CSV', 'error');
                window.showToast(`Could not import CSV: ${error.message || 'request failed'}`, 'error');
            } finally {
                api.setBusy(false);
            }
        });
        fileInput.click();
    }

    async function exportXlsx() {
        api.setBusy(true, 'Exporting XLSX...');
        const result = await exportSumXlsx(state.workbookId, state.activeSheetId);
        api.setBusy(false);
        if (result?.error) {
            api.setStatus(result.error.message || 'Could not export XLSX', 'error');
            window.showToast(`Could not export XLSX: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        try {
            const binary = atob(String(result.content || ''));
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
            const blob = new Blob([bytes], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = result.filename || `${state.title || 'workbook'}.xlsx`;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
        } catch (error) {
            api.setStatus('XLSX could not be decoded', 'error');
            window.showToast(`XLSX could not be decoded: ${error.message || 'unknown error'}`, 'error');
            return;
        }
        api.setStatus('XLSX exported', 'success');
        window.showToast('XLSX exported', 'success');
    }

    function importXlsx() {
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            api.setBusy(true, 'Importing XLSX...');
            try {
                const buffer = await file.arrayBuffer();
                const bytes = new Uint8Array(buffer);
                let binary = '';
                const chunkSize = 0x8000;
                for (let i = 0; i < bytes.length; i += chunkSize) {
                    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
                }
                const base64 = btoa(binary);
                let result = await importSumXlsx(state.workbookId, state.activeSheetId, base64, state.revision);
                if (result?.error && result.error.code === 409) {
                    const fresh = await getSumWorkbook(state.workbookId);
                    if (!fresh?.error) {
                        state.revision = Number(fresh.current_revision) || state.revision;
                        result = await importSumXlsx(state.workbookId, state.activeSheetId, base64, state.revision);
                    }
                }
                if (result?.error) {
                    api.setStatus(result.error.message || 'Could not import XLSX', 'error');
                    window.showToast(`Could not import XLSX: ${result.error.message || 'request failed'}`, 'error');
                    if (Number(result.error.code) === 409) {
                        api.surfaceConflict('The XLSX import conflicted with another editor\u2019s changes and was not applied. Reload the server copy and try again.');
                    }
                    return;
                }
                state.revision = Number(result.revision) || state.revision;
                window.showToast(`Imported ${result.cells || 0} cells from XLSX`, 'success');
                await api.loadViewport();
            } catch (error) {
                api.setStatus(error.message || 'Could not import XLSX', 'error');
                window.showToast(`Could not import XLSX: ${error.message || 'request failed'}`, 'error');
            } finally {
                api.setBusy(false);
            }
        });
        fileInput.click();
    }

    async function downloadWorkbookFile() {
        api.setBusy(true, 'Downloading workbook...');
        const result = await downloadSumWorkbookFile(state.workbookId);
        api.setBusy(false);
        if (result?.error) {
            api.setStatus(result.error.message || 'Could not download workbook', 'error');
            window.showToast(`Could not download workbook: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        try {
            const binary = atob(String(result.content || ''));
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
            const blob = new Blob([bytes], { type: 'application/octet-stream' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = result.filename || `${state.title || 'workbook'}.plexisum`;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
        } catch (error) {
            api.setStatus('Workbook file could not be decoded', 'error');
            window.showToast(`Workbook file could not be decoded: ${error.message || 'unknown error'}`, 'error');
            return;
        }
        api.setStatus('Workbook downloaded', 'success');
        window.showToast('Workbook downloaded', 'success');
    }

    function uploadWorkbookFile() {
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = '.plexisum,application/octet-stream';
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            api.setBusy(true, 'Uploading workbook...');
            try {
                const buffer = await file.arrayBuffer();
                const bytes = new Uint8Array(buffer);
                let binary = '';
                const chunkSize = 0x8000;
                for (let i = 0; i < bytes.length; i += chunkSize) {
                    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
                }
                const base64 = btoa(binary);
                let result = await uploadSumWorkbookFile(state.workbookId, base64, state.revision);
                if (result?.error && result.error.code === 409) {
                    const fresh = await getSumWorkbook(state.workbookId);
                    if (!fresh?.error) {
                        state.revision = Number(fresh.current_revision) || state.revision;
                        result = await uploadSumWorkbookFile(state.workbookId, base64, state.revision);
                    }
                }
                if (result?.error) {
                    api.setStatus(result.error.message || 'Could not upload workbook', 'error');
                    window.showToast(`Could not upload workbook: ${result.error.message || 'request failed'}`, 'error');
                    if (Number(result.error.code) === 409) {
                        api.surfaceConflict('The workbook upload conflicted with another editor\u2019s changes and was not applied. Reload the server copy and try again.');
                    }
                    return;
                }
                state.revision = Number(result.revision) || state.revision;
                window.showToast('Workbook uploaded', 'success');
                await api.loadViewport();
            } catch (error) {
                api.setStatus(error.message || 'Could not upload workbook', 'error');
                window.showToast(`Could not upload workbook: ${error.message || 'request failed'}`, 'error');
            } finally {
                api.setBusy(false);
            }
        });
        fileInput.click();
    }

    function deleteWorkbook() {
        if (!window.confirm(`Delete workbook "${state.title}"? This can be restored later.`)) return;
        api.setBusy(true, 'Deleting workbook...');
        void (async () => {
            const result = await deleteSumWorkbook(state.workbookId);
            api.setBusy(false);
            if (result?.error) {
                api.setStatus(result.error.message || 'Could not delete workbook', 'error');
                window.showToast(`Could not delete workbook: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            window.showToast('Workbook deleted', 'success');
            if (typeof onBack === 'function') onBack();
        })();
    }

    async function takeSnapshot() {
        api.setBusy(true, 'Creating snapshot...');
        const result = await createSumSnapshot(state.workbookId);
        api.setBusy(false);
        if (result?.error) {
            api.setStatus(result.error.message || 'Could not create snapshot', 'error');
            window.showToast(`Could not create snapshot: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        window.showToast(`Snapshot created at revision ${result.revision || state.revision}`, 'success');
        api.setStatus(`Snapshot created at revision ${result.revision || state.revision}`, 'success');
        await api.loadSnapshots();
    }

    async function loadSnapshots() {
        const result = await listSumSnapshots(state.workbookId);
        if (!result?.error) {
            state.snapshots = Array.isArray(result.items) ? result.items : [];
        }
    }

    Object.assign(api, { exportCsv, importCsv, exportXlsx, importXlsx, downloadWorkbookFile, uploadWorkbookFile, deleteWorkbook, takeSnapshot, loadSnapshots });
}
