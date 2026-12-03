'use client'

import { useEffect, useState, useCallback } from 'react'
import {
  Bar, BarChart, Line, LineChart,
  CartesianGrid, XAxis, YAxis,
} from 'recharts'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartLegend,
  ChartLegendContent,
  type ChartConfig,
} from '@/components/ui/chart'
import {
  BarChart2, TrendingUp, Car, Bike, Moon, AlertTriangle,
  RefreshCw, ArrowUpRight, Calendar, SlidersHorizontal, History,
  FileSpreadsheet, FileText, Columns3,
} from 'lucide-react'
import { SessionHistory } from '@/components/reports/SessionHistory'
import type { ExportColumn } from '@/lib/reportExport'
import type { HistoryExportRow } from '@/lib/sessionHistoryExport'
import { exportRevenueSummaryExcel, exportRevenueSummaryPDF } from '@/lib/revenueSummaryExport'
import { exportVehicleCountExcel, exportVehicleCountPDF } from '@/lib/vehicleCountExport'
import { DateTimeRangeFilter } from '@/components/ui/DateTimeRangeFilter'

interface MonthlyRow { _id: string; total: number; count: number; car: number; motorcycle: number; carOvernight: number; motorcycleOvernight: number; overnight: number; overnightCount: number; lostFines: number }
interface DailyRow   { _id: string; total: number; count: number; car: number; motorcycle: number; carOvernight: number; motorcycleOvernight: number; carRevenue: number; motorcycleRevenue: number; carOvernightRevenue: number; motorcycleOvernightRevenue: number; overnight: number; overnightCount: number; lostFines: number; lostCardCount: number; lostFineRefunds?: number }
interface TypeRow    { _id: string; total: number; count: number; avg: number; avgDurationMin: number }
interface Summary    { total: number; count: number; avg: number; lostFines: number; lostCardCount: number; lostCardHold: number; lostCardIncome: number; lostCardIncomeCash: number; lostCardIncomeTransfer: number; maxFee: number; cash: number; transfer: number; lostFineRefunds: number; lostFineRefundCount: number; lostFineRefundCash: number; lostFineRefundTransfer: number; fineTotal: number; fineBreakdown: { name: string; total: number }[] }
interface AvgOccupancy { car: number; motorcycle: number }
interface HourlyRow { hour: number; total: number; count: number; car: number; motorcycle: number; carOvernight: number; motorcycleOvernight: number; avgTotal: number; avgCount: number }
interface ReportData {
  period: string; startDate: string; endDate: string
  daily: DailyRow[]; monthly: MonthlyRow[]; byType: TypeRow[]; summary: Summary
  lostCardHoldRows?: { date: string; amount: number }[]
  lostCardIncomeRows?: { date: string; amount: number }[]
  avgOccupancy: AvgOccupancy
  hourly: HourlyRow[]; periodDays: number
}

type PeriodKey = 'day' | 'week' | 'month' | 'custom'
const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'day',    label: 'วันนี้'    },
  { key: 'week',   label: '7 วัน'    },
  { key: 'month',  label: 'เดือนนี้' },
  { key: 'custom', label: 'กำหนดเอง' },
]

const TYPE_META: Record<string, { label: string; icon: typeof Car; color: string; bg: string; grad: string }> = {
  car:        { label: 'รถยนต์',       icon: Car,  color: '#A16207', bg: 'rgba(161,98,7,0.1)',  grad: 'linear-gradient(135deg,#713F12,#A16207)' },
  motorcycle: { label: 'รถจักรยานยนต์', icon: Bike, color: '#0891B2', bg: 'rgba(8,145,178,0.1)',  grad: 'linear-gradient(135deg,#164E63,#0891B2)' },
  overnightCar:        { label: 'ค้างคืนรถยนต์',         icon: Moon, color: '#7C3AED', bg: 'rgba(124,58,237,0.1)', grad: 'linear-gradient(135deg,#4C1D95,#7C3AED)' },
  overnightMotorcycle: { label: 'ค้างคืนรถจักรยานยนต์', icon: Moon, color: '#EC4899', bg: 'rgba(236,72,153,0.1)', grad: 'linear-gradient(135deg,#9D174D,#EC4899)' },
}

// ── ตารางรายวัน: คอลัมน์ที่โชว์/export ได้ (วันที่ล็อกไว้เสมอ) ──
const REPORT_COLUMNS: ExportColumn[] = [
  { key: '_id',        label: 'วันที่' ,            pdfLabel: 'Date' },
  { key: 'car',        label: 'รถยนต์ (บาท)',        pdfLabel: 'Car (THB)' },
  { key: 'motorcycle', label: 'รถจักรยานยนต์ (บาท)', pdfLabel: 'Motorcycle (THB)' },
  { key: 'overnight',  label: 'ค้างคืน (บาท)',       pdfLabel: 'Overnight (THB)' },
  { key: 'lostFines',  label: 'ค่าปรับ (บาท)',       pdfLabel: 'Fines (THB)' },
  { key: 'count',      label: 'จำนวนคัน',            pdfLabel: 'Count' },
  { key: 'total',      label: 'รวม (บาท)',           pdfLabel: 'Total (THB)' },
]
const REPORT_COLUMNS_STORAGE_KEY = 'np_reports_columns'

// ── Chart configs ────────────────────────────────────────────────
const legacyDailyChartConfig = {
  car:        { label: 'รถยนต์',       color: '#A16207' },
  motorcycle: { label: 'รถจักรยานยนต์', color: '#0891B2' },
  overnight:  { label: 'ค้างคืน',     color: '#7C3AED' },
} satisfies ChartConfig

const dailyChartConfig = {
  car:                 { label: 'รถยนต์', color: '#A16207' },
  carOvernight:        { label: 'ค้างคืนรถยนต์', color: '#7C3AED' },
  motorcycle:          { label: 'รถจักรยานยนต์', color: '#0891B2' },
  motorcycleOvernight: { label: 'ค้างคืนรถจักรยานยนต์', color: '#EC4899' },
} satisfies ChartConfig

const monthlyChartConfig = {
  car:                 { label: 'รถยนต์',               color: '#CA8A04' },
  carOvernight:        { label: 'ค้างคืนรถยนต์',         color: '#7C3AED' },
  motorcycle:          { label: 'รถจักรยานยนต์',         color: '#0891B2' },
  motorcycleOvernight: { label: 'ค้างคืนรถจักรยานยนต์', color: '#EC4899' },
} satisfies ChartConfig

const overnightCountChartConfig = {
  overnightCount: { label: 'รถค้างคืน', color: '#7C3AED' },
} satisfies ChartConfig

const hourlyChartConfig = {
  car:                 { label: 'รถยนต์',               color: '#CA8A04' },
  carOvernight:        { label: 'ค้างคืนรถยนต์',         color: '#7C3AED' },
  motorcycle:          { label: 'รถจักรยานยนต์',         color: '#0891B2' },
  motorcycleOvernight: { label: 'ค้างคืนรถจักรยานยนต์', color: '#EC4899' },
} satisfies ChartConfig

const fmt         = (n: number) => n.toLocaleString('th-TH')
const toInputDate = (d: Date)   => d.toISOString().slice(0, 10)
const toInputDateTime = (d: Date, endOfDay = false) => `${toInputDate(d)}T${endOfDay ? '23:59' : '00:00'}`
const fmtDurationMin = (min: number) => {
  const h = Math.floor(min / 60), m = Math.round(min % 60)
  return h > 0 ? `${h}ชม. ${m}น.` : `${m}น.`
}

function shortDate(iso: string) {
  const d = new Date(iso + (iso.length === 7 ? '-01' : ''))
  return d.toLocaleDateString('th-TH', { day: iso.length === 10 ? 'numeric' : undefined, month: 'short' })
}
function formatDateThai(iso: string) {
  return new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })
}
function shortNum(v: number) {
  if (v >= 1000000) return `${(v / 1000000).toFixed(1)}M`
  if (v >= 1000)    return `${(v / 1000).toFixed(0)}k`
  return fmt(v)
}
function thaiMonth(iso: string) {
  return new Date(iso + '-01').toLocaleDateString('th-TH', { month: 'short', year: '2-digit' })
}

// ── Main page ─────────────────────────────────────────────────────
function DailyRevenueTable({ rows, summary }: { rows: DailyRow[]; summary: Summary }) {
  const columns = [
    { key: 'carRevenue', label: 'รถยนต์', color: '#A16207' },
    { key: 'carOvernightRevenue', label: 'ค้างคืนรถยนต์', color: '#7C3AED' },
    { key: 'motorcycleRevenue', label: 'รถจักรยานยนต์', color: '#0891B2' },
    { key: 'motorcycleOvernightRevenue', label: 'ค้างคืนรถจักรยานยนต์', color: '#EC4899' },
  ] as const
  return (
    <div className="bg-white rounded-xl overflow-hidden" style={{ border: '1px solid #E8ECF4' }}>
      <div className="flex items-center gap-2 px-5 py-3" style={{ borderBottom: '1px solid #E8ECF4', background: '#FAFBFF' }}>
        <Calendar className="size-3.5 text-slate-400" />
        <p className="text-xs font-bold text-slate-700">ตารางรายได้แต่ละวัน</p>
        <span className="ml-auto text-[10px] text-slate-400">{rows.length} วัน</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead><tr style={{ background: '#F8FAFF', borderBottom: '1px solid #E8ECF4' }}>
            <th className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-400 whitespace-nowrap">วันที่</th>
            {columns.map(column => <th key={column.key} className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-400 whitespace-nowrap">{column.label}</th>)}
            <th className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-400 whitespace-nowrap">ค่าปรับบัตรหาย</th>
            <th className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-400 whitespace-nowrap">คืนค่าปรับบัตรหาย</th>
            <th className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-400 whitespace-nowrap">คัน</th>
            <th className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-400 whitespace-nowrap">รวม</th>
          </tr></thead>
          <tbody>{[...rows].reverse().map((row, index) => <tr key={row._id} style={{ background: index % 2 === 0 ? 'white' : '#FAFBFF', borderBottom: '1px solid #F1F5F9' }}>
            <td className="px-4 py-2.5 text-xs font-bold text-slate-700 whitespace-nowrap">{shortDate(row._id)}</td>
            {columns.map(column => { const value = row[column.key]; return <td key={column.key} className="px-4 py-2.5 text-xs font-semibold" style={{ color: value > 0 ? column.color : '#CBD5E1' }}>{value > 0 ? `฿${fmt(value)}` : '—'}</td> })}
            <td className="px-4 py-2.5 text-xs font-semibold" style={{ color: row.lostFines > 0 ? '#DC2626' : '#CBD5E1' }}>{row.lostFines > 0 ? `฿${fmt(row.lostFines)}` : '—'}</td>
            <td className="px-4 py-2.5 text-xs font-semibold" style={{ color: (row.lostFineRefunds ?? 0) > 0 ? '#DC2626' : '#CBD5E1' }}>{(row.lostFineRefunds ?? 0) > 0 ? `-฿${fmt(row.lostFineRefunds ?? 0)}` : '—'}</td>
            <td className="px-4 py-2.5 text-xs font-semibold text-slate-600">{row.count}</td>
            <td className="px-4 py-2.5 text-xs font-bold" style={{ color: '#A16207' }}>฿{fmt(row.total)}</td>
          </tr>)}</tbody>
          <tfoot><tr style={{ background: '#EEF2FF', borderTop: '2px solid #C7D2FE' }}>
            <td className="px-4 py-2.5 text-xs font-bold text-slate-800">รวมทั้งหมด</td>
            {columns.map(column => <td key={column.key} className="px-4 py-2.5 text-xs font-bold" style={{ color: column.color }}>฿{fmt(rows.reduce((total, row) => total + row[column.key], 0))}</td>)}
            <td className="px-4 py-2.5 text-xs font-bold" style={{ color: '#DC2626' }}>฿{fmt(summary.lostFines)}</td>
            <td className="px-4 py-2.5 text-xs font-bold" style={{ color: '#DC2626' }}>-฿{fmt(summary.lostFineRefunds ?? 0)}</td>
            <td className="px-4 py-2.5 text-xs font-bold text-slate-800">{summary.count}</td>
            <td className="px-4 py-2.5 text-xs font-bold" style={{ color: '#A16207' }}>฿{fmt(summary.total)}</td>
          </tr></tfoot>
        </table>
      </div>
    </div>
  )
}

export default function ReportsPage() {
  const today   = toInputDateTime(new Date(), true)
  const weekAgo = toInputDateTime(new Date(Date.now() - 6 * 86400000))

  const [tab,         setTab]         = useState<'revenue' | 'history'>('revenue')
  const [period,      setPeriod]      = useState<PeriodKey>('week')
  const [dateFrom,    setDateFrom]    = useState(weekAgo)
  const [dateTo,      setDateTo]      = useState(today)
  const [reportData,  setData]        = useState<ReportData | null>(null)
  const data = reportData!
  const [loading,     setLoading]     = useState(false)
  const [detailedExporting, setDetailedExporting] = useState(false)
  const [exportReportKind, setExportReportKind] = useState<'all' | 'summary' | 'vehicle-count'>('all')

  // คอลัมน์ที่จะโชว์ในตารางรายวัน + export — จำค่าไว้ต่อเบราว์เซอร์ (วันที่ล็อกไว้เสมอ ไม่ togglable)
  const togglableColumns = REPORT_COLUMNS.filter(c => c.key !== '_id')
  const [visibleCols, setVisibleCols] = useState<Set<string>>(() => new Set(togglableColumns.map(c => c.key)))
  const [colPanelOpen, setColPanelOpen] = useState(false)

  useEffect(() => {
    try {
      const saved = localStorage.getItem(REPORT_COLUMNS_STORAGE_KEY)
      if (saved) setVisibleCols(new Set(JSON.parse(saved)))
    } catch { /* localStorage unavailable — keep defaults */ }
  }, [])

  function handleExportExcel() {
    void exportDetailed('excel')
  }
  function handleExportPDF() {
    void exportDetailed('pdf')
  }

  async function exportDetailed(format: 'pdf' | 'excel') {
    if (!data || detailedExporting) return
    setDetailedExporting(true)
    try {
      if (exportReportKind === 'summary') {
        const summaryData = {
          startDate: data.startDate,
          endDate: data.endDate,
          daily: data.daily,
          lostCardHoldRows: data.lostCardHoldRows,
          lostCardIncomeRows: data.lostCardIncomeRows,
          summary: data.summary,
        }
        if (format === 'excel') exportRevenueSummaryExcel(summaryData)
        else exportRevenueSummaryPDF(summaryData)
        return
      }
      if (exportReportKind === 'vehicle-count') {
        const from = period === 'custom' ? dateFrom : data.startDate
        const to = period === 'custom' ? dateTo : data.endDate
        const response = await fetch(`/api/reports/vehicle-counts?dateFrom=${encodeURIComponent(from)}&dateTo=${encodeURIComponent(to)}`)
        const countData = await response.json()
        if (!response.ok) throw new Error(countData.error ?? 'โหลดรายงานจำนวนรถไม่สำเร็จ')
        if (format === 'excel') exportVehicleCountExcel(countData)
        else exportVehicleCountPDF(countData)
        return
      }
      const from = period === 'custom' ? dateFrom : data.startDate
      const to = period === 'custom' ? dateTo : data.endDate
      const qs = new URLSearchParams({ dateFrom: from, dateTo: to, reportMode: 'revenue' })
      const [historyResponse, refundResponse] = await Promise.all([
        fetch(`/api/reports/history?${qs}`),
        fetch(`/api/history/refunds?${qs}`),
      ])
      const historyData = await historyResponse.json()
      const refundData = await refundResponse.json()
      if (!historyResponse.ok) throw new Error(historyData.error ?? 'โหลดรายการจอดไม่สำเร็จ')
      if (!refundResponse.ok) throw new Error(refundData.error ?? 'โหลดรายการคืนเงินไม่สำเร็จ')

      const refundRows: HistoryExportRow[] = (refundData.refunds ?? []).map((refund: {
        id: string; sessionId: string; cardUid: string; plate: string; amount: number
        paymentMethod: 'cash' | 'qr'; refundedAt: string; operatorName?: string
        cardType: string; originalEntryTime?: string; originalExitTime?: string
      }) => ({
        _id: `refund:${refund.id}`,
        cardUid: refund.cardUid,
        cardType: refund.cardType,
        plate: refund.plate,
        entryTime: refund.originalEntryTime ?? refund.refundedAt,
        exitTime: refund.originalExitTime,
        durationMin: 0,
        fee: 0,
        discountAmount: 0,
        lostFine: 0,
        totalFee: 0,
        paymentMethod: refund.paymentMethod,
        status: 'completed',
        note: 'คืนค่าปรับบัตรหาย',
        transactionType: 'refund',
        refundedAt: refund.refundedAt,
        refundAmount: refund.amount,
        originalSessionId: refund.sessionId,
        refundOperatorName: refund.operatorName,
      }))
      const splitRows: HistoryExportRow[] = (historyData.sessions ?? []).flatMap((session: HistoryExportRow) => {
        const isLost = session.lostCard === true || session.lostFine > 0 || session.status === 'lost'
        if (!isLost || session.lostFine <= 0 || !session.exitTime) return [session]
        const parkingRow: HistoryExportRow = { ...session, lostFine: 0, lostCard: false, totalFee: Math.max(0, session.totalFee - session.lostFine) }
        const dueAt = new Date(new Date(session.exitTime).getTime() + 3 * 24 * 60 * 60 * 1000)
        const refund = (refundData.refunds ?? []).find((item: { sessionId: string; refundedAt: string }) => item.sessionId === session._id)
        const refundedBeforeDue = refund && new Date(refund.refundedAt).getTime() < dueAt.getTime()
        const eventType: HistoryExportRow['transactionType'] = refundedBeforeDue || dueAt > new Date() ? 'lost-hold' : 'lost-income'
        const eventRow: HistoryExportRow = {
          ...session,
          _id: `${session._id}:${dueAt.toISOString()}`,
          entryTime: eventType === 'lost-income' ? dueAt.toISOString() : session.exitTime,
          exitTime: undefined,
          fee: 0,
          fineAmount: 0,
          discountAmount: 0,
          lostFine: session.lostFine,
          lostCard: true,
          totalFee: session.lostFine,
          transactionType: eventType,
        }
        return [parkingRow, eventRow]
      })
      const rows: HistoryExportRow[] = [...splitRows, ...refundRows]
        .sort((a, b) => new Date(b.transactionType === 'refund' ? (b.refundedAt ?? b.entryTime) : b.entryTime).getTime()
          - new Date(a.transactionType === 'refund' ? (a.refundedAt ?? a.entryTime) : a.entryTime).getTime())
      if (!rows.length) throw new Error('ไม่มีรายการในช่วงวันที่เลือก')

      const { exportHistoryExcel, exportHistoryPDF } = await import('@/lib/sessionHistoryExport')
      const options = {
        includePhotos: false,
        description: `รายการจอดและคืนค่าปรับ · ${from.replace('T', ' ')} ถึง ${to.replace('T', ' ')}`,
        signal: new AbortController().signal,
        onProgress: () => undefined,
        reportKind: 'revenue' as const,
      }
      if (format === 'excel') await exportHistoryExcel(rows, options)
      else await exportHistoryPDF(rows, options)
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'ส่งออกข้อมูลไม่สำเร็จ')
    } finally {
      setDetailedExporting(false)
    }
  }

  const fetchReport = useCallback(async (p: PeriodKey, from: string, to: string) => {
    setLoading(true)
    try {
      const url = p === 'custom'
        ? `/api/reports/revenue?period=custom&dateFrom=${from}&dateTo=${to}`
        : `/api/reports/revenue?period=${p}`
      setData(await (await fetch(url)).json())
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (period !== 'custom') fetchReport(period, dateFrom, dateTo)
  }, [period, fetchReport]) // eslint-disable-line react-hooks/exhaustive-deps

  function applyCustom() {
    if (dateFrom && dateTo) fetchReport('custom', dateFrom, dateTo)
  }

  return (
    <>
      {/* ── HEADER ── */}
      <header className="reports-page-header shrink-0 bg-white" style={{ borderBottom: '1px solid #E8ECF4' }}>
        <div className="reports-header-main flex flex-wrap items-center justify-between gap-2 px-6 py-2 min-h-14">
          <div className="reports-header-title flex items-center gap-3 shrink-0">
            <div className="size-7 rounded-lg flex items-center justify-center"
              style={{ background: 'rgba(161,98,7,0.08)' }}>
              <BarChart2 className="size-3.5" style={{ color: '#A16207' }} />
            </div>
            <div>
              <h1 className="text-sm font-bold text-slate-900 leading-none">{tab === 'history' ? 'ประวัติรายการ' : 'รายงานรายได้'}</h1>
              {tab === 'revenue' && data && (
                <p className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1">
                  <Calendar className="size-2.5" />
                  {formatDateThai(data.startDate)} — {formatDateThai(data.endDate)}
                </p>
              )}
            </div>
          </div>

          <div className="reports-header-controls flex items-center gap-2">
            <div className="flex items-center rounded-lg p-0.5 gap-0.5" style={{ background: '#F1F5F9' }}>
              {[
                { key: 'revenue' as const, label: 'รายได้',       icon: BarChart2 },
                { key: 'history' as const, label: 'ประวัติรายการ', icon: History   },
              ].map(t => {
                const TIcon = t.icon
                return (
                  <button key={t.key} onClick={() => setTab(t.key)}
                    className="h-7 px-3 rounded-md text-[11px] font-semibold transition-all flex items-center gap-1"
                    style={tab === t.key
                      ? { background: 'white', color: '#A16207', boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }
                      : { color: '#94A3B8' }}>
                    <TIcon className="size-3" />
                    {t.label}
                  </button>
                )
              })}
            </div>

            {tab === 'revenue' && (
              <>
                <div className="flex items-center rounded-lg p-0.5 gap-0.5" style={{ background: '#F1F5F9' }}>
                  {PERIODS.map(p => (
                    <button key={p.key}
                      onClick={() => {
                        setPeriod(p.key)
                        if (p.key !== 'custom') fetchReport(p.key, dateFrom, dateTo)
                      }}
                      className="h-7 px-3 rounded-md text-[11px] font-semibold transition-all flex items-center gap-1"
                      style={period === p.key
                        ? { background: 'white', color: '#A16207', boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }
                        : { color: '#94A3B8' }}>
                      {p.key === 'custom' && <SlidersHorizontal className="size-3" />}
                      {p.label}
                    </button>
                  ))}
                </div>
                <button onClick={() => fetchReport(period, dateFrom, dateTo)} disabled={loading}
                  className="size-8 rounded-lg flex items-center justify-center hover:bg-slate-100 transition-colors disabled:opacity-50">
                  <RefreshCw className={`size-3.5 text-slate-400 ${loading ? 'animate-spin' : ''}`} />
                </button>

                <div className="w-px h-5 bg-slate-200" />

                {/* เลือกคอลัมน์ที่จะโชว์/export */}
                <div className="relative">
                  <button onClick={() => setColPanelOpen(v => !v)}
                    className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 transition-colors"
                    style={{ border: '1px solid #E2E8F0' }}>
                    <Columns3 className="size-3.5" /> หัวข้อรายงาน
                  </button>
                  {colPanelOpen && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setColPanelOpen(false)} />
                      <div className="absolute right-0 top-9 z-50 w-56 rounded-xl bg-white p-2 shadow-lg"
                        style={{ border: '1px solid #E8ECF4' }}>
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide px-2 py-1">
                          รูปแบบไฟล์ Export
                        </p>
                        {[
                          { value: 'all' as const, label: 'รายงานรายการทั้งหมด' },
                          { value: 'summary' as const, label: 'รายงานสรุปรายได้' },
                          { value: 'vehicle-count' as const, label: 'รายงานจำนวนรถทั้งหมด' },
                        ].map(option => (
                          <button key={option.value} onClick={() => setExportReportKind(option.value)}
                            className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-semibold text-left hover:bg-slate-50 transition-colors"
                            style={{ color: exportReportKind === option.value ? '#1E293B' : '#94A3B8' }}>
                            <span className="size-4 rounded-full flex items-center justify-center shrink-0"
                              style={{ border: `1px solid ${exportReportKind === option.value ? '#A16207' : '#CBD5E1'}` }}>
                              {exportReportKind === option.value && <span className="size-2 rounded-full" style={{ background: '#A16207' }} />}
                            </span>
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {/* Export */}
                <button onClick={handleExportExcel} disabled={!data || data.daily.length === 0 || detailedExporting}
                  title="Export Excel"
                  className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 transition-colors disabled:opacity-40"
                  style={{ border: '1px solid #E2E8F0' }}>
                  <FileSpreadsheet className="size-3.5" style={{ color: '#059669' }} /> {detailedExporting ? 'กำลังสร้าง…' : 'Excel'}
                </button>
                <button onClick={handleExportPDF} disabled={!data || data.daily.length === 0 || detailedExporting}
                  title="Export PDF"
                  className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 transition-colors disabled:opacity-40"
                  style={{ border: '1px solid #E2E8F0' }}>
                  <FileText className="size-3.5" style={{ color: '#DC2626' }} /> PDF
                </button>
              </>
            )}
          </div>
        </div>

        {tab === 'revenue' && period === 'custom' && (
          <div className="px-6 pb-3">
            <DateTimeRangeFilter dateFrom={dateFrom} dateTo={dateTo}
              onChange={(from, to) => { setDateFrom(from); setDateTo(to) }}
              onClear={() => { setPeriod('week'); fetchReport('week', dateFrom, dateTo) }}
              onApply={applyCustom} />
          </div>
        )}
      </header>

      {/* ── BODY ── */}
      <div className="flex-1 overflow-auto bg-slate-50/60">
        {tab === 'history' && (
          <div className="p-5">
            <SessionHistory />
          </div>
        )}

        {tab === 'revenue' && loading && !data && (
          <div className="flex items-center justify-center h-40">
            <RefreshCw className="size-5 text-slate-300 animate-spin" />
          </div>
        )}

        {tab === 'revenue' && data && (
          <div className="p-5 space-y-4">

            {/* KPI strip */}
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
              {[
                { label: 'รายได้รวม',      value: `฿${fmt(data.summary.total + (data.summary.lostCardIncome ?? 0))}`,            sub: `เงินสด ฿${fmt((data.summary.cash ?? 0) + (data.summary.lostCardIncomeCash ?? 0))} · เงินโอน ฿${fmt((data.summary.transfer ?? 0) + (data.summary.lostCardIncomeTransfer ?? 0))}`, icon: TrendingUp,    grad: 'linear-gradient(135deg,#713F12,#A16207)', glow: 'rgba(161,98,7,0.22)'  },
                { label: 'ค่าปรับรวม',      value: `฿${fmt(data.summary.fineTotal ?? 0)}`,    sub: 'รายละเอียดค่าปรับ',                  icon: AlertTriangle, grad: 'linear-gradient(135deg,#7F1D1D,#DC2626)', glow: 'rgba(220,38,38,0.22)'  },
                { label: 'คืนค่าปรับบัตรหาย', value: `฿${fmt(data.summary.lostFineRefunds ?? 0)}`, sub: `เงินสด ฿${fmt(data.summary.lostFineRefundCash ?? 0)} · เงินโอน ฿${fmt(data.summary.lostFineRefundTransfer ?? 0)}`, icon: RefreshCw, grad: 'linear-gradient(135deg,#14532D,#16A34A)', glow: 'rgba(22,163,74,0.22)' },
                { label: 'Hold รอครบ 3 วัน (ทดสอบ)', value: `฿${fmt(data.summary.lostCardHold ?? 0)}`, sub: 'ค่าปรับบัตรหายที่ยังรอดำเนินการ', icon: History, grad: 'linear-gradient(135deg,#334155,#64748B)', glow: 'rgba(100,116,139,0.22)' },
                { label: 'รายได้บัตรหาย', value: `฿${fmt(data.summary.lostCardIncome ?? 0)}`, sub: 'ไม่คืนบัตรภายใน 3 วัน (ทดสอบ)', icon: ArrowUpRight, grad: 'linear-gradient(135deg,#065F46,#10B981)', glow: 'rgba(16,185,129,0.22)' },
              ].map(k => {
                const Icon = k.icon
                return (
                  <div key={k.label} className="rounded-xl p-4 text-white relative overflow-hidden"
                    style={{ background: k.grad, boxShadow: `0 4px 18px ${k.glow}` }}>
                    <div className="absolute -top-3 -right-3 size-16 rounded-full pointer-events-none"
                      style={{ background: 'rgba(255,255,255,0.07)' }} />
                    <Icon className="size-4 opacity-75 mb-3" strokeWidth={1.75} />
                    <p className="text-2xl font-bold leading-none">{k.value}</p>
                    <p className="text-[10px] font-semibold opacity-65 mt-1">{k.label}</p>
                    {k.label === 'รายได้รวม' ? (
                      <div className="mt-1 text-sm font-bold leading-5 opacity-85">
                        <p>เงินสด ฿{fmt(data.summary.cash ?? 0)}</p>
                        <p>เงินโอน ฿{fmt(data.summary.transfer ?? 0)}</p>
                      </div>
                    ) : (
                      <p className="text-[10px] font-semibold opacity-75 mt-0.5">{k.sub}</p>
                    )}
                    {k.label === 'ค่าปรับรวม' && (data.summary.fineBreakdown?.length ?? 0) > 0 && (
                      <div className="mt-2 space-y-0.5 text-[10px] font-semibold opacity-85">
                        {(data.summary.fineBreakdown ?? []).map(row => (
                          <p key={row.name} className="flex justify-between gap-2">
                            <span className="truncate">{row.name}</span>
                            <span className="shrink-0">฿{fmt(row.total)}</span>
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            {/* Type breakdown */}
            {data.daily.length > 0 && (
              <div className="grid grid-cols-4 gap-3">
                {['car', 'overnightCar', 'motorcycle', 'overnightMotorcycle'].map(t => {
                  const row  = data.byType.find(r => r._id === t)
                  const meta = TYPE_META[t]
                  const Icon = meta.icon
                  const pct  = data.summary.total > 0 && row ? Math.round(row.total / data.summary.total * 100) : 0
                  return (
                    <div key={t} className="bg-white rounded-xl p-4 relative overflow-hidden"
                      style={{ border: '1px solid #E8ECF4' }}>
                      <div className="absolute -top-4 -right-4 size-20 rounded-full pointer-events-none"
                        style={{ background: meta.bg }} />
                      <div className="flex items-center gap-2.5 mb-3">
                        <div className="size-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: meta.bg }}>
                          <Icon className="size-4" style={{ color: meta.color }} strokeWidth={1.75} />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-800">{meta.label}</p>
                          <p className="text-[10px] text-slate-400">{pct}% ของรายได้รวม</p>
                        </div>
                      </div>
                      {row ? (
                        <>
                          <p className="text-2xl font-bold leading-none mb-1" style={{ color: meta.color }}>฿{fmt(row.total)}</p>
                          <div className="flex items-center gap-3 text-[10px] text-slate-500 mb-3 flex-wrap">
                            <span>{fmt(row.count)} ครั้ง</span>
                            <span className="w-px h-3 bg-slate-200" />
                            <span>เฉลี่ย ฿{fmt(Math.round(row.avg))}</span>
                            <span className="w-px h-3 bg-slate-200" />
                            <span>จอดเฉลี่ย {fmtDurationMin(row.avgDurationMin ?? 0)}</span>
                          </div>
                          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: '#F1F5F9' }}>
                            <div className="h-1.5 rounded-full" style={{ width: `${pct}%`, background: meta.grad }} />
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-slate-300 py-2">ไม่มีข้อมูล</p>
                      )}
                    </div>
                  )
                })}
              </div>
            )}


            {/* ── ค่าเฉลี่ยจำนวนรถในลาน ── */}
            <div className="grid grid-cols-2 gap-3">
              {([
                { key: 'car' as const,        label: 'รถยนต์',       icon: Car,  color: '#A16207', bg: 'rgba(161,98,7,0.08)'  },
                { key: 'motorcycle' as const, label: 'รถจักรยานยนต์', icon: Bike, color: '#0891B2', bg: 'rgba(8,145,178,0.08)' },
              ]).map(({ key, label, icon: Icon, color, bg }) => (
                <div key={key} className="bg-white rounded-xl p-4 flex items-center gap-3.5"
                  style={{ border: '1px solid #E8ECF4' }}>
                  <div className="size-9 rounded-lg flex items-center justify-center shrink-0" style={{ background: bg }}>
                    <Icon className="size-4" style={{ color }} strokeWidth={1.75} />
                  </div>
                  <div>
                    <p className="text-lg font-black leading-none" style={{ color }}>
                      {data.avgOccupancy[key].toLocaleString('th-TH')} <span className="text-xs font-semibold text-slate-400">คัน</span>
                    </p>
                    <p className="text-[10px] text-slate-400 mt-1">จำนวนรถในลานเฉลี่ย ({label})</p>
                  </div>
                </div>
              ))}
            </div>
            {/* กราฟรายชั่วโมง */}
            <div className="bg-white rounded-xl overflow-hidden" style={{ border: '1px solid #E8ECF4' }}>
              <div className="flex items-center justify-between px-5 pt-4 pb-2">
                <div>
                  <p className="text-sm font-bold text-slate-900">รายได้รายชั่วโมง</p>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    รายได้แยกตามชั่วโมงที่รถออก รวม {data.periodDays} วันในช่วงที่เลือก
                  </p>
                </div>
              </div>
              <div className="px-2 pb-4">
                <ChartContainer config={hourlyChartConfig} className="h-[220px] w-full">
                  <LineChart data={data.hourly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="#F1F5F9" />
                    <XAxis
                      dataKey="hour"
                      tickLine={false}
                      axisLine={false}
                      tickMargin={8}
                      tickFormatter={h => `${h}:00`}
                      tick={{ fontSize: 10, fill: '#94A3B8' }}
                      interval={1}
                    />
                    <YAxis domain={[0, 'auto']}
                      tickLine={false}
                      axisLine={false}
                      tickMargin={4}
                      tickFormatter={v => `฿${shortNum(v)}`}
                      tick={{ fontSize: 10, fill: '#94A3B8' }}
                      width={52}
                    />
                    <ChartTooltip
                      cursor={{ fill: 'rgba(161,98,7,0.06)' }}
                      content={
                        <ChartTooltipContent
                          labelFormatter={v => `${v}:00 - ${(Number(v) + 1) % 24}:00`}
                          formatter={(value, name) => [
                            `฿${fmt(Math.round(Number(value)))}`,
                            hourlyChartConfig[name as keyof typeof hourlyChartConfig]?.label ?? name,
                          ]}
                        />
                      }
                    />
                    <ChartLegend content={<ChartLegendContent />} />
                    <Line dataKey="car" type="monotone" stroke="var(--color-car)" strokeWidth={2} dot={false} />
                    <Line dataKey="carOvernight" type="monotone" stroke="var(--color-carOvernight)" strokeWidth={2} dot={false} />
                    <Line dataKey="motorcycle" type="monotone" stroke="var(--color-motorcycle)" strokeWidth={2} dot={false} />
                    <Line dataKey="motorcycleOvernight" type="monotone" stroke="var(--color-motorcycleOvernight)" strokeWidth={2} dot={false} />
                  </LineChart>
                </ChartContainer>
              </div>
            </div>

            {/* ── DAILY AREA CHART (chart-tooltip-default) ── */}
            {data.daily.length > 0 ? (
              <div className="bg-white rounded-xl overflow-hidden" style={{ border: '1px solid #E8ECF4' }}>
                <div className="flex items-center justify-between px-5 pt-4 pb-2">
                  <div>
                    <p className="text-sm font-bold text-slate-900">รายได้รายวัน</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">{data.daily.length} วัน ในช่วงที่เลือก</p>
                  </div>
                </div>
                <div className="px-2 pb-4">
                  <ChartContainer config={dailyChartConfig} className="h-[220px] w-full">
                    <LineChart data={data.daily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="#F1F5F9" />
                      <XAxis
                        dataKey="_id"
                        tickLine={false}
                        axisLine={false}
                        tickMargin={8}
                        tickFormatter={shortDate}
                        tick={{ fontSize: 10, fill: '#94A3B8' }}
                        interval={data.daily.length > 14 ? Math.ceil(data.daily.length / 8) - 1 : 0}
                      />
                    <YAxis domain={[0, 'auto']}
                        tickLine={false}
                        axisLine={false}
                        tickMargin={4}
                        tickFormatter={v => `฿${shortNum(v)}`}
                        tick={{ fontSize: 10, fill: '#94A3B8' }}
                        width={52}
                      />
                      <ChartTooltip
                        cursor={{ stroke: '#E2E8F0', strokeWidth: 1 }}
                        content={
                          <ChartTooltipContent
                            indicator="dot"
                            labelFormatter={v => shortDate(String(v))}
                            formatter={(value, name) => [
                              `฿${fmt(Number(value))}`,
                              dailyChartConfig[name as keyof typeof dailyChartConfig]?.label ?? name,
                            ]}
                          />
                        }
                      />
                      <ChartLegend content={<ChartLegendContent />} />
                      <Line dataKey="car" type="monotone" stroke="var(--color-car)" strokeWidth={2} dot={false} />
                      <Line dataKey="carOvernight" type="monotone" stroke="var(--color-carOvernight)" strokeWidth={2} dot={false} />
                      <Line dataKey="motorcycle" type="monotone" stroke="var(--color-motorcycle)" strokeWidth={2} dot={false} />
                      <Line dataKey="motorcycleOvernight" type="monotone" stroke="var(--color-motorcycleOvernight)" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ChartContainer>
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-xl flex flex-col items-center justify-center py-16"
                style={{ border: '1px solid #E8ECF4' }}>
                <BarChart2 className="size-8 text-slate-200 mb-2" />
                <p className="text-sm font-bold text-slate-400">ไม่มีข้อมูลในช่วงนี้</p>
                <p className="text-xs text-slate-300 mt-1">ลองเปลี่ยนช่วงเวลา</p>
              </div>
            )}

            {/* ── MONTHLY BAR CHART (chart-bar-interactive) ── */}
            {data.monthly.length > 0 && (
              <div className="bg-white rounded-xl overflow-hidden" style={{ border: '1px solid #E8ECF4' }}>
                {/* interactive header */}
                <div className="flex items-stretch" style={{ borderBottom: '1px solid #E8ECF4' }}>
                  <div className="px-5 py-4 flex-1 flex items-center gap-3">
                    <BarChart2 className="size-4 text-slate-400" />
                    <div>
                      <p className="text-sm font-bold text-slate-900">รายได้รายเดือน</p>
                      <p className="text-[10px] text-slate-400">12 เดือนล่าสุด · คลิกเพื่อเลือกมุมมอง</p>
                    </div>
                  </div>
                </div>

                {/* bar chart */}
                <div className="px-2 pb-4 pt-2">
                  <ChartContainer config={monthlyChartConfig} className="h-[220px] w-full">
                    <BarChart
                      data={data.monthly}
                      margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} stroke="#F1F5F9" />
                      <XAxis
                        dataKey="_id"
                        tickLine={false}
                        axisLine={false}
                        tickMargin={8}
                        tickFormatter={thaiMonth}
                        tick={{ fontSize: 10, fill: '#94A3B8' }}
                      />
                      <YAxis domain={[0, 'auto']}
                        tickLine={false}
                        axisLine={false}
                        tickMargin={4}
                        tickFormatter={v => `฿${shortNum(v)}`}
                        tick={{ fontSize: 10, fill: '#94A3B8' }}
                        width={52}
                      />
                      <ChartTooltip
                        cursor={{ fill: 'rgba(161,98,7,0.04)' }}
                        content={
                          <ChartTooltipContent
                            indicator="dot"
                            labelFormatter={v => thaiMonth(String(v))}
                            formatter={(value, name) => [
                              `฿${fmt(Number(value))}`,
                              monthlyChartConfig[name as keyof typeof monthlyChartConfig]?.label ?? name,
                            ]}
                          />
                        }
                      />
                      <ChartLegend content={<ChartLegendContent />} />
                      <Bar dataKey="car" fill="var(--color-car)" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="carOvernight" fill="var(--color-carOvernight)" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="motorcycle" fill="var(--color-motorcycle)" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="motorcycleOvernight" fill="var(--color-motorcycleOvernight)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ChartContainer>
                </div>
              </div>
            )}

            {/* กราฟค้างคืน: วัน/จำนวนคัน */}
            {false && data.daily.some(r => r.overnightCount > 0) && (
              <div className="bg-white rounded-xl overflow-hidden" style={{ border: '1px solid #E8ECF4' }}>
                <div className="px-5 pt-4 pb-2">
                  <p className="text-sm font-bold text-slate-900">กราฟค้างคืน — วัน / จำนวนคัน</p>
                  <p className="text-[10px] text-slate-400 mt-0.5">จำนวนรถที่โดนคิดอัตราค้างคืนในแต่ละวัน</p>
                </div>
                <div className="px-2 pb-4">
                  <ChartContainer config={overnightCountChartConfig} className="h-[180px] w-full">
                    <BarChart data={data.daily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="#F1F5F9" />
                      <XAxis
                        dataKey="_id"
                        tickLine={false}
                        axisLine={false}
                        tickMargin={8}
                        tickFormatter={shortDate}
                        tick={{ fontSize: 10, fill: '#94A3B8' }}
                        interval={data.daily.length > 14 ? Math.ceil(data.daily.length / 8) - 1 : 0}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        tickMargin={4}
                        allowDecimals={false}
                        tick={{ fontSize: 10, fill: '#94A3B8' }}
                        width={28}
                      />
                      <ChartTooltip
                        cursor={{ fill: 'rgba(124,58,237,0.06)' }}
                        content={
                          <ChartTooltipContent
                            labelFormatter={v => shortDate(String(v))}
                            formatter={(value) => [`${value} คัน`, 'รถค้างคืน']}
                          />
                        }
                      />
                      <Bar dataKey="overnightCount" fill="var(--color-overnightCount)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ChartContainer>
                </div>
              </div>
            )}


            {/* Table */}
            {data.daily.length > 0 && <DailyRevenueTable rows={data.daily} summary={data.summary} />}
            {data && false && data.daily.length > 0 && (
              <div className="bg-white rounded-xl overflow-hidden" style={{ border: '1px solid #E8ECF4' }}>
                <div className="flex items-center gap-2 px-5 py-3"
                  style={{ borderBottom: '1px solid #E8ECF4', background: '#FAFBFF' }}>
                  <Calendar className="size-3.5 text-slate-400" />
                  <p className="text-xs font-bold text-slate-700">ตารางรายได้แต่ละวัน</p>
                  <span className="ml-auto text-[10px] text-slate-400">{data.daily.length} วัน</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr style={{ background: '#F8FAFF', borderBottom: '1px solid #E8ECF4' }}>
                        <th className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-400 uppercase tracking-wide whitespace-nowrap">วันที่</th>
                        {visibleCols.has('car')        && <th className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-400 uppercase tracking-wide whitespace-nowrap">รถยนต์</th>}
                        {visibleCols.has('motorcycle') && <th className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-400 uppercase tracking-wide whitespace-nowrap">รถจักรยานยนต์</th>}
                        {visibleCols.has('overnight')  && <th className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-400 uppercase tracking-wide whitespace-nowrap">ค้างคืน</th>}
                        {visibleCols.has('lostFines')  && <th className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-400 uppercase tracking-wide whitespace-nowrap">ค่าปรับ</th>}
                        {visibleCols.has('count')      && <th className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-400 uppercase tracking-wide whitespace-nowrap">คัน</th>}
                        {visibleCols.has('total')      && <th className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-400 uppercase tracking-wide whitespace-nowrap">รวม</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {[...data.daily].reverse().map((row, i) => (
                        <tr key={row._id}
                          className="hover:bg-yellow-50/50 transition-colors"
                          style={{ background: i % 2 === 0 ? 'white' : '#FAFBFF', borderBottom: '1px solid #F1F5F9' }}>
                          <td className="px-4 py-2.5 text-xs font-bold text-slate-700 whitespace-nowrap">{shortDate(row._id)}</td>
                          {visibleCols.has('car') &&
                            <td className="px-4 py-2.5 text-xs font-semibold" style={{ color: row.car        > 0 ? '#A16207' : '#CBD5E1' }}>{row.car        > 0 ? `฿${fmt(row.car)}`        : '—'}</td>}
                          {visibleCols.has('motorcycle') &&
                            <td className="px-4 py-2.5 text-xs font-semibold" style={{ color: row.motorcycle > 0 ? '#0891B2' : '#CBD5E1' }}>{row.motorcycle > 0 ? `฿${fmt(row.motorcycle)}` : '—'}</td>}
                          {visibleCols.has('overnight') &&
                            <td className="px-4 py-2.5 text-xs font-semibold" style={{ color: row.overnight  > 0 ? '#7C3AED' : '#CBD5E1' }}>{row.overnight  > 0 ? `฿${fmt(row.overnight)}`  : '—'}</td>}
                          {visibleCols.has('lostFines') &&
                            <td className="px-4 py-2.5 text-xs font-semibold" style={{ color: row.lostFines  > 0 ? '#DC2626' : '#CBD5E1' }}>{row.lostFines  > 0 ? `฿${fmt(row.lostFines)}`  : '—'}</td>}
                          {visibleCols.has('count') &&
                            <td className="px-4 py-2.5 text-xs font-semibold text-slate-600">{row.count}</td>}
                          {visibleCols.has('total') &&
                            <td className="px-4 py-2.5 text-xs font-bold" style={{ color: '#A16207' }}>฿{fmt(row.total)}</td>}
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr style={{ background: '#EEF2FF', borderTop: '2px solid #C7D2FE' }}>
                        <td className="px-4 py-2.5 text-xs font-bold text-slate-800">รวมทั้งหมด</td>
                        {visibleCols.has('car') &&
                          <td className="px-4 py-2.5 text-xs font-bold" style={{ color: '#A16207' }}>฿{fmt(data.daily.reduce((s,r)=>s+r.car,0))}</td>}
                        {visibleCols.has('motorcycle') &&
                          <td className="px-4 py-2.5 text-xs font-bold" style={{ color: '#0891B2' }}>฿{fmt(data.daily.reduce((s,r)=>s+r.motorcycle,0))}</td>}
                        {visibleCols.has('overnight') &&
                          <td className="px-4 py-2.5 text-xs font-bold" style={{ color: '#7C3AED' }}>฿{fmt(data.daily.reduce((s,r)=>s+r.overnight,0))}</td>}
                        {visibleCols.has('lostFines') &&
                          <td className="px-4 py-2.5 text-xs font-bold" style={{ color: '#DC2626' }}>฿{fmt(data.summary.lostFines)}</td>}
                        {visibleCols.has('count') &&
                          <td className="px-4 py-2.5 text-xs font-bold text-slate-800">{data.summary.count}</td>}
                        {visibleCols.has('total') &&
                          <td className="px-4 py-2.5 text-xs font-bold" style={{ color: '#A16207' }}>฿{fmt(data.summary.total)}</td>}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}

            {/* ตารางสรุปค้างคืน */}
            {false && (() => {
              const overnightRows = data.daily.filter(r => r.overnightCount > 0)
              if (overnightRows.length === 0) return null
              const totalOvernightCount   = overnightRows.reduce((s, r) => s + r.overnightCount, 0)
              const totalOvernightRevenue = overnightRows.reduce((s, r) => s + r.overnight, 0)
              return (
                <div className="bg-white rounded-xl overflow-hidden" style={{ border: '1px solid #E8ECF4' }}>
                  <div className="flex items-center gap-2 px-5 py-3"
                    style={{ borderBottom: '1px solid #E8ECF4', background: '#FAFBFF' }}>
                    <Moon className="size-3.5 text-slate-400" />
                    <p className="text-xs font-bold text-slate-700">ตารางสรุปค้างคืน</p>
                    <span className="ml-auto text-[10px] text-slate-400">{overnightRows.length} วัน</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr style={{ background: '#F8FAFF', borderBottom: '1px solid #E8ECF4' }}>
                          {['วันที่', 'จำนวนคัน (ค้างคืน)', 'รายได้ค้างคืน', '% ของรายได้วันนั้น'].map(h => (
                            <th key={h} className="px-4 py-2.5 text-left text-[10px] font-bold text-slate-400 uppercase tracking-wide whitespace-nowrap">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {[...overnightRows].reverse().map((row, i) => (
                          <tr key={row._id}
                            className="hover:bg-violet-50/50 transition-colors"
                            style={{ background: i % 2 === 0 ? 'white' : '#FAFBFF', borderBottom: '1px solid #F1F5F9' }}>
                            <td className="px-4 py-2.5 text-xs font-bold text-slate-700 whitespace-nowrap">{shortDate(row._id)}</td>
                            <td className="px-4 py-2.5 text-xs font-semibold text-slate-600">{row.overnightCount} คัน</td>
                            <td className="px-4 py-2.5 text-xs font-bold" style={{ color: '#7C3AED' }}>฿{fmt(row.overnight)}</td>
                            <td className="px-4 py-2.5 text-xs font-semibold text-slate-600">
                              {row.total > 0 ? `${Math.round(row.overnight / row.total * 100)}%` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr style={{ background: '#F5F3FF', borderTop: '2px solid #DDD6FE' }}>
                          <td className="px-4 py-2.5 text-xs font-bold text-slate-800">รวมทั้งหมด</td>
                          <td className="px-4 py-2.5 text-xs font-bold text-slate-800">{totalOvernightCount} คัน</td>
                          <td className="px-4 py-2.5 text-xs font-bold" style={{ color: '#7C3AED' }}>฿{fmt(totalOvernightRevenue)}</td>
                          <td className="px-4 py-2.5 text-xs font-bold text-slate-800">
                            {data.summary.total > 0 ? `${Math.round(totalOvernightRevenue / data.summary.total * 100)}%` : '—'}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )
            })()}

          </div>
        )}
      </div>
    </>
  )
}
