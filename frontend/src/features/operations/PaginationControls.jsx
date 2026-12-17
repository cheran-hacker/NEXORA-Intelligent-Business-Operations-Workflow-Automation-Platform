export function PaginationControls({ pagination, onPageChange }) {
  if (!pagination || pagination.pages < 2) return null;
  return (
    <nav className="pagination-controls" aria-label="Pagination">
      <span>Page {pagination.page} of {pagination.pages} · {pagination.total} records</span>
      <div>
        <button className="button button-outline" type="button" disabled={pagination.page <= 1} onClick={() => onPageChange(pagination.page - 1)}>Previous</button>
        <button className="button button-outline" type="button" disabled={pagination.page >= pagination.pages} onClick={() => onPageChange(pagination.page + 1)}>Next</button>
      </div>
    </nav>
  );
}
