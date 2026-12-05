import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type {
  BackupExecutionRecord,
  BackupFileRecord,
  CloudStorageQuota,
  DailyMetricPoint,
  DashboardMetrics,
} from '../types/backup';
import {
  formatBytes,
  formatDateBR,
  formatDateTimeBR,
  formatDuration,
  formatNumberBR,
  formatPercent,
} from './backupCalculations';

export interface ReportExportOptions {
  condominiumName: string;
  syndicName: string;
  managerName: string;
  periodLabel: string;
  metrics: DashboardMetrics;
  quota: CloudStorageQuota;
  files: BackupFileRecord[];
  executions: BackupExecutionRecord[];
  periodSeries: DailyMetricPoint[];
  generatedAtIso: string;
}

export function exportAdministrativePDF(options: ReportExportOptions): string {
  const {
    condominiumName,
    syndicName,
    managerName,
    periodLabel,
    metrics,
    quota,
    files,
    executions,
    periodSeries,
    generatedAtIso,
  } = options;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Cabeçalho executivo sóbrio
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 34, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('RELATÓRIO ADMINISTRATIVO — CENTRAL DE BACKUP EM NUVEM', 14, 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`${condominiumName}  |  Destinatário: ${syndicName}`, 14, 21);
  doc.text(
    `Responsável: ${managerName}  |  Período: ${periodLabel}  |  Atualizado em: ${formatDateTimeBR(generatedAtIso)}`,
    14,
    27
  );

  // Faixa de aviso quando Google Drive ainda está aguardando conexão
  let currentY = 40;
  if (!quota.isConnected) {
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(217, 119, 6);
    doc.roundedRect(14, currentY, pageWidth - 28, 9, 1.5, 1.5, 'FD');
    doc.setTextColor(146, 64, 14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(
      'AGUARDANDO CONEXÃO: Conta Google Drive institucional ainda não vinculada nesta estação.',
      17,
      currentY + 5.8
    );
    currentY += 14;
  }

  // 1. Resumo de Armazenamento & Economia
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1. Resumo de Armazenamento e Economia de Transferência', 14, currentY);
  currentY += 3;

  const firstStorageGB = periodSeries[0]?.usedGB ?? 0;
  const lastStorageGB = periodSeries[periodSeries.length - 1]?.usedGB ?? 0;
  const growthGB = Math.max(0, lastStorageGB - firstStorageGB);

  autoTable(doc, {
    startY: currentY,
    head: [['Indicador', 'Valor Atual', 'Observação Técnica']],
    body: [
      [
        'Capacidade total da nuvem',
        quota.isConnected ? formatBytes(metrics.totalCapacityBytes) : 'Aguardando vinculação',
        quota.sourceLabel,
      ],
      [
        'Espaço utilizado',
        quota.isConnected ? formatBytes(metrics.usedBytes) : 'Aguardando vinculação',
        quota.isConnected ? `${formatPercent(metrics.usedPercent)} da capacidade` : 'Sem vínculo Google Drive ativo',
      ],
      [
        'Espaço disponível',
        quota.isConnected ? formatBytes(metrics.availableBytes) : 'Aguardando vinculação',
        'Saldo livre para novos backups',
      ],
      [
        'Crescimento no período',
        `+${growthGB.toFixed(1).replace('.', ',')} GB`,
        `${periodLabel} (${firstStorageGB.toFixed(1)} GB → ${lastStorageGB.toFixed(1)} GB)`,
      ],
      [
        'Total de arquivos protegidos',
        formatNumberBR(metrics.totalProtectedFiles),
        `${metrics.deletedLocallyPreservedCount} preservado(s) após exclusão local`,
      ],
      ['Volume de dados transferidos', formatBytes(metrics.transferredBytesTotal), 'Envio incremental acumulado'],
      [
        'Economia de transferência',
        `${formatPercent(metrics.incrementalSavingsPercent)} (${formatBytes(metrics.incrementalSavingsBytes)})`,
        'Arquivos idênticos preservados sem reenvio',
      ],
      ['Último backup bem-sucedido', formatDateTimeBR(metrics.lastSuccessfulBackupAt), 'Verificado com integridade SHA-256'],
      ['Data da última atualização', formatDateTimeBR(generatedAtIso), 'Timestamp de emissão do relatório'],
    ],
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], fontSize: 8.5 },
    bodyStyles: { fontSize: 8.2, textColor: [30, 41, 59] },
    margin: { left: 14, right: 14 },
  });

  currentY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // 2. Histórico de Backups
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('2. Histórico de Execuções de Backup', 14, currentY);

  const executionRows =
    executions.length > 0
      ? executions.slice(0, 10).map((run) => [
          run.id,
          formatDateTimeBR(run.startedAt),
          formatDuration(run.durationSeconds),
          run.origin === 'manual' ? `Manual (${run.responsibleUser ?? 'Gerente'})` : 'Automático',
          formatNumberBR(run.filesAnalyzed),
          formatNumberBR(run.newAndModifiedFiles),
          String(run.failedFiles),
          formatBytes(run.transferredBytes),
          run.result.toUpperCase(),
        ])
      : [['—', 'Nenhuma execução registrada.', '—', '—', '0', '0', '0', '0 B', 'AGUARDANDO']];

  autoTable(doc, {
    startY: currentY + 3,
    head: [['ID', 'Início', 'Duração', 'Origem', 'Analisados', 'Novos/Mod.', 'Falhas', 'Transferido', 'Resultado']],
    body: executionRows,
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5, textColor: [30, 41, 59] },
    margin: { left: 14, right: 14 },
  });

  currentY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // 3. Falhas, Pendências e Arquivos Não Salvos
  const unsavedOrFailed = files.filter((f) => ['falha', 'pendente', 'novo', 'modificado'].includes(f.status));
  if (currentY > 230) {
    doc.addPage();
    currentY = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('3. Arquivos Modificados, Não Salvos, Falhas e Pendências', 14, currentY);

  autoTable(doc, {
    startY: currentY + 3,
    head: [['Arquivo', 'Pasta de Origem', 'Status', 'Modificado Local', 'Salvo na Nuvem', 'Motivo / Situação']],
    body:
      unsavedOrFailed.length > 0
        ? unsavedOrFailed.map((f) => [
            f.name,
            f.sourceFolder,
            f.status.toUpperCase(),
            formatDateTimeBR(f.localModifiedAt),
            formatDateTimeBR(f.lastUploadedAt),
            f.failureReason ?? 'Aguardando sincronização incremental',
          ])
        : [['Nenhuma pendência', '—', 'OK', '—', '—', 'Nenhum arquivo pendente ou com falha.']],
    theme: 'grid',
    headStyles: { fillColor: [180, 83, 9], fontSize: 7.5 },
    bodyStyles: { fontSize: 7.3, textColor: [30, 41, 59] },
    margin: { left: 14, right: 14 },
  });

  currentY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // 4. Arquivos Protegidos e Verificados
  const protectedFiles = files.filter((f) => f.status === 'salvo' || f.status === 'identico');
  if (currentY > 230) {
    doc.addPage();
    currentY = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`4. Arquivos Protegidos na Nuvem (${protectedFiles.length} registros)`, 14, currentY);

  autoTable(doc, {
    startY: currentY + 3,
    head: [['Arquivo', 'Categoria', 'Tamanho', 'Salvo na Nuvem', 'Integridade', 'Versões']],
    body:
      protectedFiles.length > 0
        ? protectedFiles.map((f) => [
            f.name,
            f.category,
            formatBytes(f.sizeBytes),
            formatDateTimeBR(f.lastUploadedAt),
            f.integrityStatus === 'verificado' ? 'SHA-256 Íntegro' : f.integrityStatus,
            String(f.versionsCount),
          ])
        : [['Nenhum arquivo sincronizado na nuvem até o momento.', '—', '0 B', '—', '—', '0']],
    theme: 'striped',
    headStyles: { fillColor: [22, 101, 52], fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5, textColor: [30, 41, 59] },
    margin: { left: 14, right: 14 },
  });

  const fileName = `Relatorio_Backup_Sindico_${formatDateBR(generatedAtIso).replace(/\//g, '-')}.pdf`;
  doc.save(fileName);
  return fileName;
}

export function exportAdministrativeExcel(options: ReportExportOptions): string {
  const {
    condominiumName,
    syndicName,
    managerName,
    periodLabel,
    metrics,
    quota,
    files,
    executions,
    periodSeries,
    generatedAtIso,
  } = options;

  const wb = XLSX.utils.book_new();

  // Aba 1: Resumo Executivo
  const firstGB = periodSeries[0]?.usedGB ?? 0;
  const lastGB = periodSeries[periodSeries.length - 1]?.usedGB ?? 0;
  const summaryRows = [
    ['Condomínio', condominiumName],
    ['Destinatário (Síndico)', syndicName],
    ['Responsável Técnico', managerName],
    ['Período Analisado', periodLabel],
    [
      'Estado da Conexão',
      quota.isConnected
        ? `Produção (Google Drive — ${quota.accountEmail ?? 'Conta conectada'})`
        : 'Aguardando vinculação com o Google Drive',
    ],
    ['Data da Última Atualização', formatDateTimeBR(generatedAtIso)],
    [],
    ['INDICADORES DE ARMAZENAMENTO E ECONOMIA', 'VALOR'],
    ['Capacidade Total da Nuvem', quota.isConnected ? formatBytes(metrics.totalCapacityBytes) : 'Aguardando vinculação'],
    ['Espaço Utilizado', quota.isConnected ? formatBytes(metrics.usedBytes) : 'Aguardando vinculação'],
    ['Espaço Disponível', quota.isConnected ? formatBytes(metrics.availableBytes) : 'Aguardando vinculação'],
    ['Percentual Ocupado', quota.isConnected ? formatPercent(metrics.usedPercent) : '0,0%'],
    ['Crescimento no Período (GB)', `${(lastGB - firstGB).toFixed(1).replace('.', ',')} GB`],
    ['Total de Arquivos Protegidos', metrics.totalProtectedFiles],
    ['Arquivos Novos', metrics.newFilesCount],
    ['Arquivos Modificados', metrics.modifiedFilesCount],
    ['Arquivos Idênticos Preservados', metrics.identicalPreservedCount],
    ['Arquivos Não Salvos', metrics.notUploadedCount],
    ['Arquivos Pendentes', metrics.pendingFilesCount],
    ['Arquivos com Falhas', metrics.failedFilesCount],
    ['Excluídos Localmente e Preservados na Nuvem', metrics.deletedLocallyPreservedCount],
    ['Volume de Dados Transferidos', formatBytes(metrics.transferredBytesTotal)],
    ['Economia de Transferência (Bytes)', formatBytes(metrics.incrementalSavingsBytes)],
    ['Economia de Transferência (%)', formatPercent(metrics.incrementalSavingsPercent)],
    ['Último Backup Bem-Sucedido', formatDateTimeBR(metrics.lastSuccessfulBackupAt)],
    ['Próximo Backup Agendado', formatDateTimeBR(metrics.nextScheduledBackupAt)],
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumo Armazenamento');

  // Aba 2: Histórico de Backups
  const wsHistory = XLSX.utils.json_to_sheet(
    executions.map((run) => ({
      'ID Execução': run.id,
      Início: formatDateTimeBR(run.startedAt),
      Término: formatDateTimeBR(run.endedAt),
      Duração: formatDuration(run.durationSeconds),
      Origem: run.origin === 'manual' ? 'Manual' : 'Automático',
      Responsável: run.responsibleUser ?? 'Sistema',
      'Arquivos Analisados': run.filesAnalyzed,
      'Novos e Modificados': run.newAndModifiedFiles,
      'Idênticos Preservados': run.identicalPreservedFiles,
      'Arquivos com Falhas': run.failedFiles,
      'Dados Transferidos': formatBytes(run.transferredBytes),
      'Pasta Remota Atualizada': run.remoteFolderUpdated ? 'Sim' : 'Não',
      'Resultado Final': run.result,
    }))
  );
  XLSX.utils.book_append_sheet(wb, wsHistory, 'Histórico Backups');

  // Aba 3: Arquivos Protegidos
  const wsProtected = XLSX.utils.json_to_sheet(
    files
      .filter((f) => f.status === 'salvo' || f.status === 'identico')
      .map((f) => ({
        Arquivo: f.name,
        'Pasta de Origem': f.sourceFolder,
        'Localização na Nuvem': f.cloudPath,
        Categoria: f.category,
        Tamanho: formatBytes(f.sizeBytes),
        'Modificado Localmente': formatDateTimeBR(f.localModifiedAt),
        'Salvo na Nuvem': formatDateTimeBR(f.lastUploadedAt),
        'Última Verificação': formatDateTimeBR(f.lastVerifiedAt),
        Integridade: f.integrityStatus,
        Versões: f.versionsCount,
        'Excluído Localmente': f.isDeletedLocally ? 'Sim (Preservado)' : 'Não',
      }))
  );
  XLSX.utils.book_append_sheet(wb, wsProtected, 'Arquivos Protegidos');

  // Aba 4: Modificados, Não Salvos e Falhas
  const wsPending = XLSX.utils.json_to_sheet(
    files
      .filter((f) => ['modificado', 'novo', 'pendente', 'falha'].includes(f.status))
      .map((f) => ({
        Arquivo: f.name,
        'Pasta de Origem': f.sourceFolder,
        Status: f.status,
        Tamanho: formatBytes(f.sizeBytes),
        'Modificado Localmente': formatDateTimeBR(f.localModifiedAt),
        'Último Envio': formatDateTimeBR(f.lastUploadedAt),
        Integridade: f.integrityStatus,
        'Motivo / Pendência': f.failureReason ?? 'Aguardando próximo ciclo',
      }))
  );
  XLSX.utils.book_append_sheet(wb, wsPending, 'Falhas e Pendências');

  // Aba 5: Crescimento do Armazenamento
  const wsGrowth = XLSX.utils.json_to_sheet(
    periodSeries.map((pt) => ({
      Data: formatDateBR(pt.date),
      'Armazenamento Utilizado (GB)': pt.usedGB,
      'Arquivos Novos': pt.newFiles,
      'Arquivos Modificados': pt.modifiedFiles,
      'Volume Transferido (GB)': pt.transferredGB,
      'Backups Concluídos': pt.completedBackups,
      'Backups Incompletos': pt.incompleteBackups,
      'Backups com Falha': pt.failedBackups,
    }))
  );
  XLSX.utils.book_append_sheet(wb, wsGrowth, 'Crescimento Período');

  const fileName = `Relatorio_Backup_Sindico_${formatDateBR(generatedAtIso).replace(/\//g, '-')}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}
