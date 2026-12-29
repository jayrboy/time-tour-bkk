import type { ReactNode } from "react";

type Props = {
  title: string;
  columns: string[];
  children: ReactNode;
  empty?: string;
  className?: string;
};

export function AdminTable({
  title,
  columns,
  children,
  empty,
  className,
}: Props) {
  return (
    <div className={["tt-table-wrap", className].filter(Boolean).join(" ")}>
      <table className="tt-table" aria-label={title}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {empty ? (
            <tr className="tt-detail">
              <td colSpan={columns.length} className="tt-empty">
                {empty}
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  );
}
