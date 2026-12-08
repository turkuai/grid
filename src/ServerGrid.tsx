import React, { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { useServerDelete, useServerGet, useServerPost } from './api/api.js';
import { getCsrfToken } from './api/csrf.js';
import ConfirmDialog from './ConfirmDialog.js';
import DataSetView from './DataSetView.js';
import type { GridLabels, RowAction } from './Grid.js';
import Grid from './Grid.js';
import PlusButton from './PlusButton.js';
import type { DialogLabels } from './ServerGridEditDialog.js';
import ServerGridEditDialog from './ServerGridEditDialog.js';
import './styles/Admin.css';

export type FormDataState = Record<string, unknown>;
export type RowData = Record<string, unknown>;
export type ColumnRenderers = Record<string, React.ComponentType<{ value: unknown; data: RowData }>>;
export type Columns = Array<string | ColumnConfig>;

export class ServerGridLabels {
  loading: string = 'Loading...';
  add: string = 'Add';
  updateFailed: string = 'Failed to update item';
  itemUpdated: string = 'Item updated successfully!';
  listViewRequiresProps: string = 'List view requires both renderItem and loadPage props.';
  confirmDeleteTitle: string = 'Confirm deletion';
  confirmDeleteMessage: string = 'Are you sure you want to remove this item?';
  confirmDeleteLabel: string = 'Delete';
  deletingLabel: string = 'Deleting...';
  cancelLabel: string = 'Cancel';
  editTitle: string = 'Edit';
  addTitle: string = 'Add';
  grid?: GridLabels;
  dialog?: DialogLabels;

  constructor(overrides?: Partial<ServerGridLabels>) {
    if (overrides) {
      Object.assign(this, overrides);
    }
  }
}

export type ColumnConfig = {
  field: string;
  displayName?: string;
  valueGetter?: (row: RowData) => unknown;
};

export type ServerGridProps = {
  columns: Columns;
  columnRenderers: ColumnRenderers | undefined;
  path: string;
  allowEditing: boolean;
  allowDelete: boolean;
  pageSize: number;
  showAddButton: boolean;
  formComponent?: React.ComponentType<FormComponentProps>;
  transformAddPayload?: (payload: Record<string, unknown>, context: { path: string }) => Record<string, unknown>;
  transformEditPayload?: (payload: Record<string, unknown>, context?: { path: string }) => Record<string, unknown>;
  query: string | undefined;
  viewMode?: 'grid' | 'list';
  renderItem?: React.ComponentType<{ data: RowData }>;
  loadPage?: (page: number) => Promise<RowData[]>;
  getApiBase: () => string;
  showNot: (message: string, type: 'success' | 'error') => void;
  rowActions?: RowAction[];
  labels: ServerGridLabels;
};

export type FormComponentProps = {
  data: FormDataState;
  setData: Dispatch<SetStateAction<FormDataState>>;
  errors?: Record<string, string[]>;
};

export default function ServerGrid({
  columns,
  columnRenderers,
  path,
  allowEditing = false,
  allowDelete = false,
  pageSize = 20,
  showAddButton = true,
  formComponent: FormComponent,
  transformAddPayload,
  transformEditPayload,
  query,
  viewMode,
  renderItem,
  loadPage,
  getApiBase,
  showNot,
  rowActions,

  labels,
  ...rest // anything else you want to pass to Grid
}: ServerGridProps): React.JSX.Element {
  const text = useMemo(
    () => ({
      loading: labels.loading,
      add: labels.add,
      updateFailed: labels.updateFailed,
      itemUpdated: labels.itemUpdated,
      listViewRequiresProps: labels.listViewRequiresProps,
      confirmDeleteTitle: labels.confirmDeleteTitle,
      confirmDeleteMessage: labels.confirmDeleteMessage,
      confirmDeleteLabel: labels.confirmDeleteLabel,
      deletingLabel: labels.deletingLabel,
      cancelLabel: labels.cancelLabel,
      editTitle: labels.editTitle,
      addTitle: labels.addTitle,
    }),
    [labels],
  );
  const [data, setData] = useState<RowData[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [isAdding, setIsAdding] = useState<boolean>(false);
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [editingRow, setEditingRow] = useState<RowData | null>(null);
  const [formData, setFormData] = useState<FormDataState>({});
  const [validationErrors, setValidationErrors] = useState<Record<string, string[]>>({});
  const [deleteTarget, setDeleteTarget] = useState<RowData | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [search, setSearch] = useState(query ?? '');
  const isListMode = viewMode === 'list';

  useEffect(() => {
    setSearch(query ?? '');
    setCurrentPage(1);
  }, [query]);

  // Use hooks for HTTP operations
  const fetchData = useServerGet(path, currentPage, search, setData, setTotalPages, setLoading, setError, getApiBase);
  const performDelete = useServerDelete(path, fetchData, setError, showNot, getApiBase);

  const handleAddRow = useServerPost(path, fetchData, setIsAdding, setValidationErrors, transformAddPayload, showNot, getApiBase);

  useEffect(() => {
    if (!isListMode) {
      fetchData();
    }
  }, [fetchData, isListMode]);

  const handleDeleteRequest = (row: RowData) => {
    if (!row || !row.id) return;
    setDeleteTarget(row);
  };

  const handleEditRequest = (row: RowData) => {
    if (!row || !row.id) {
      console.error('Row has no ID');
      return;
    }

    setFormData({ ...row });
    setValidationErrors({});
    setEditingRow(row);
    setIsEditing(true);
  };

  const handleCloseEditModal = () => {
    setIsEditing(false);
    setEditingRow(null);
    setFormData({});
    setValidationErrors({});
  };

  const handleSaveEdit = async () => {
    if (!editingRow || !editingRow.id) {
      console.error('No row to edit');
      return;
    }

    try {
      let updateUrl = `${path.split('?')[0]}/${editingRow.id}`;

      if (!updateUrl.startsWith('/api/')) {
        const cleanPath = updateUrl.startsWith('/') ? updateUrl.slice(1) : updateUrl;
        updateUrl = `/api/${cleanPath}`;
      }

      const payload: Record<string, unknown> = { ...formData };

      // Remove technical/metadata fields (but NOT confirmPassword yet - transformEditPayload needs it for validation)
      delete payload.id;
      delete payload.created_at;
      delete payload.updated_at;

      // Apply transformEditPayload if provided
      const finalPayload = typeof transformEditPayload === 'function' ? transformEditPayload(payload, { path }) : payload;

      const res = await fetch(getApiBase() + updateUrl, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify(finalPayload),
      });

      if (!res.ok) {
        let msg = text.updateFailed;
        try {
          const errorData = await res.json();

          if (errorData.errors) {
            setValidationErrors(errorData.errors);
          }

          const validationMessages = Object.values(errorData.errors ?? {})
            .flatMap((messages) => (Array.isArray(messages) ? messages : [messages]))
            .filter((message): message is string => typeof message === 'string' && message.trim() !== '');

          msg = validationMessages.length > 0 ? validationMessages.join(' ') : errorData.error || errorData.message || msg;
        } catch (_) {
          // ignore json parse error
        }

        throw new Error(msg);
      }

      await fetchData();
      handleCloseEditModal();
      showNot(text.itemUpdated, 'success');
    } catch (err: unknown) {
      console.error('Edit error:', err);
      const message = err instanceof Error ? err.message : text.updateFailed;
      showNot(message, 'error');
    }
  };

  const handlePreviousPage = () => {
    if (currentPage > 1) {
      setCurrentPage(currentPage - 1);
    }
  };

  const handleNextPage = () => {
    if (currentPage < totalPages) {
      setCurrentPage(currentPage + 1);
    }
  };

  const handleAdd = () => {
    setFormData({});
    setValidationErrors({});
    setIsAdding(true);
  };

  const handleCloseAddModal = () => {
    setIsAdding(false);
    setFormData({});
    setValidationErrors({});
  };

  return (
    <div style={{ position: 'relative' }}>
      {loading && <div className="grid-loading-overlay">{text.loading}</div>}
      {error && <div className="grid-error-message">{error}</div>}
      {isListMode ? (
        renderItem && loadPage ? (
          <DataSetView render={renderItem} loadPage={loadPage} />
        ) : (
          <div className="grid-error-message">{text.listViewRequiresProps}</div>
        )
      ) : (
        <Grid
          columns={columns}
          columnRenderers={columnRenderers ?? {}}
          data={data}
          allowEditing={allowEditing}
          allowDelete={allowDelete}
          pageSize={pageSize}
          onEditRow={handleEditRequest}
          onDeleteRow={handleDeleteRequest}
          onSearch={setSearch}
          topBarComponent={showAddButton ? <PlusButton title={text.add} onClick={handleAdd} /> : undefined}
          {...(labels.grid !== undefined ? { labels: labels.grid } : {})}
          {...(rowActions ? { rowActions } : {})}
          {...(rowActions ? { rowActions } : {})}
          {...rest}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          isOpen={!!deleteTarget}
          title={text.confirmDeleteTitle}
          message={text.confirmDeleteMessage}
          confirmLabel={isDeleting ? text.deletingLabel : text.confirmDeleteLabel}
          cancelLabel={text.cancelLabel}
          onCancel={() => {
            if (isDeleting) return;
            setDeleteTarget(null);
          }}
          onConfirm={async () => {
            if (isDeleting || !deleteTarget) {
              return;
            }

            setIsDeleting(true);

            try {
              await performDelete(deleteTarget);
              setDeleteTarget(null);
            } finally {
              setIsDeleting(false);
            }
          }}
          isDestructive={true}
        />
      )}

      {isAdding && FormComponent && (
        <ServerGridEditDialog
          isEditing={false}
          onCancel={handleCloseAddModal}
          onSave={() => handleAddRow(formData)}
          formComponent={<FormComponent data={formData} setData={setFormData} errors={validationErrors} />}
          labels={{
            ...(labels.dialog ?? {}),
            title: text.addTitle,
          }}
        />
      )}

      {isEditing && FormComponent && editingRow && (
        <ServerGridEditDialog
          isEditing={true}
          onCancel={handleCloseEditModal}
          onSave={handleSaveEdit}
          formComponent={<FormComponent data={formData} setData={setFormData} errors={validationErrors} />}
          labels={{
            ...(labels.dialog ?? {}),
            title: text.editTitle,
          }}
        />
      )}

      {!isListMode && totalPages > 1 && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            gap: '10px',
            marginTop: '20px',
            alignItems: 'center',
          }}
        >
          <button
            onClick={handlePreviousPage}
            disabled={currentPage === 1}
            style={{
              padding: '8px 16px',
              cursor: currentPage === 1 ? 'not-allowed' : 'pointer',
              opacity: currentPage === 1 ? 0.5 : 1,
            }}
          >
            {labels.grid?.previous ?? 'Previous'}
          </button>

          <span>
            {labels.grid?.page ?? 'Page'} {currentPage} {labels.grid?.of ?? 'of'} {totalPages}
          </span>

          <button
            onClick={handleNextPage}
            disabled={currentPage === totalPages}
            style={{
              padding: '8px 16px',
              cursor: currentPage === totalPages ? 'not-allowed' : 'pointer',
              opacity: currentPage === totalPages ? 0.5 : 1,
            }}
          >
            {labels.grid?.next ?? 'Next'}
          </button>
        </div>
      )}
    </div>
  );
}
