"use client";

import { ScoreBadge } from "@/components/features/review/score-badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "@/components/ui/table";

export type SessionRow = {
  id: string;
  date: string;
  skillName: string;
  duration: string;
  score: number;
};

export type SessionTableProps = {
  rows: ReadonlyArray<SessionRow>;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
};

/** 履歴画面のセッション一覧テーブル。削除ボタンには対象が分かる aria-label を付ける。 */
export function SessionTable({ rows, onOpen, onDelete }: SessionTableProps) {
  return (
    <Table>
      <TableHead>
        <TableRow>
          <TableHeaderCell>日時</TableHeaderCell>
          <TableHeaderCell>面接官</TableHeaderCell>
          <TableHeaderCell>所要時間</TableHeaderCell>
          <TableHeaderCell>総合</TableHeaderCell>
          <TableHeaderCell>
            <span className="sr-only">操作</span>
          </TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell>{row.date}</TableCell>
            <TableCell className="font-bold">{row.skillName}</TableCell>
            <TableCell>{row.duration}</TableCell>
            <TableCell>
              <ScoreBadge score={row.score} />
            </TableCell>
            <TableCell>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => onOpen(row.id)}>
                  閲覧
                </Button>
                <Button
                  variant="danger-outline"
                  aria-label={`${row.date}のセッションを削除`}
                  onClick={() => onDelete(row.id)}
                >
                  削除
                </Button>
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
