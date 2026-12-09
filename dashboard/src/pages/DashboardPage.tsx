import { useCallback, useEffect, useState } from 'react';
import { App, Button, Card, Col, Row, Statistic, Table, Tag, Timeline, Tabs } from 'antd';
import type { TableProps } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';

import { api } from '../api/client';
import { isSessionExpired, useAuth } from '../auth/AuthContext';
import type { Activity, DashboardKpis, DepartmentStatus, EmployeeDashboardStats } from '../api/types';

const BarChart = ({ data, height = 200, width = '100%' }: { data: { label: string; value: number }[]; height?: number; width?: string | number }) => {
  const max = Math.max(...data.map(d => d.value), 1);
  const barWidth = 36;
  const gap = 24;
  const totalWidth = data.length * (barWidth + gap);
  const svgWidth = typeof width === 'number' ? width : totalWidth;
  const leftPad = 40;
  const bottomPad = 30;
  const topPad = 10;
  const chartHeight = height - topPad - bottomPad;
  const axisStyle = { stroke: 'var(--color-border)' };
  const gridStyle = { stroke: 'var(--color-bg-hover)', strokeDasharray: '4,4' };
  const labelStyle = { fill: 'var(--color-text-muted)', fontSize: 10 };
  const valueStyle = { fill: 'var(--color-text-primary)', fontSize: 11, fontWeight: 600 };
  return (
    <svg width={svgWidth + leftPad} height={height} style={{ display: 'block', overflow: 'visible' }} role="img" aria-label="Bar chart">
      <line x1={leftPad} y1={topPad} x2={leftPad} y2={height - bottomPad} style={axisStyle} />
      <line x1={leftPad} y1={height - bottomPad} x2={svgWidth + leftPad} y2={height - bottomPad} style={axisStyle} />
      {[0, 0.25, 0.5, 0.75, 1].map(frac => (
        <line key={frac} x1={leftPad} y1={topPad + chartHeight * (1 - frac)} x2={svgWidth + leftPad} y2={topPad + chartHeight * (1 - frac)} style={gridStyle} />
      ))}
      {[0, 0.25, 0.5, 0.75, 1].map(frac => (
        <text key={frac} x={leftPad - 8} y={topPad + chartHeight * (1 - frac) + 4} textAnchor="end" style={labelStyle}>
          {Math.round(max * frac)}
        </text>
      ))}
      {data.map((d, i) => {
        const barHeight = (d.value / max) * chartHeight;
        const x = leftPad + i * (barWidth + gap) + gap / 2;
        const y = height - bottomPad - barHeight;
        return (
          <g key={i}>
            <rect x={x} y={y} width={barWidth} height={barHeight} style={{ fill: 'var(--color-accent)', rx: 3 }} />
            <text x={x + barWidth / 2} y={height - bottomPad + 15} textAnchor="middle" style={labelStyle}>{d.label}</text>
            <text x={x + barWidth / 2} y={y - 5} textAnchor="middle" style={valueStyle}>{d.value}</text>
          </g>
        );
      })}
    </svg>
  );
};

const PieChart = ({ data, size = 200 }: { data: { label: string; value: number; color: string }[]; size?: number }) => {
  const total = data.reduce((s, d) => s + d.value, 0);
  const radius = size / 2 - 20;
  const center = size / 2;
  const slices = data.reduce((acc, d) => {
    const sliceAngle = (d.value / total) * 2 * Math.PI;
    const start = acc.cumulative;
    const end = start + sliceAngle;
    const x1 = center + radius * Math.cos(start);
    const y1 = center + radius * Math.sin(start);
    const x2 = center + radius * Math.cos(end);
    const y2 = center + radius * Math.sin(end);
    const largeArc = sliceAngle > Math.PI ? 1 : 0;
    const path = `M ${center} ${center} L ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2} Z`;
    return { cumulative: end, paths: [...acc.paths, <path key={acc.paths.length} d={path} style={{ fill: d.color }} />] };
  }, { cumulative: -Math.PI / 2, paths: [] as React.ReactElement[] }).paths;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Pie chart">
      {slices}
      <circle cx={center} cy={center} r={radius * 0.55} style={{ fill: 'var(--color-bg)' }} />
    </svg>
  );
};

const LineChart = ({ data, height = 200, width = '100%' }: { data: { x: string; y: number }[]; height?: number; width?: string | number }) => {
  if (data.length === 0) return null;
  const maxY = Math.max(...data.map(d => d.y), 1);
  const minY = Math.min(...data.map(d => d.y), 0);
  const svgWidth = typeof width === 'number' ? width : 560;
  const leftPad = 40;
  const rightPad = 20;
  const topPad = 10;
  const bottomPad = 30;
  const chartWidth = svgWidth - leftPad - rightPad;
  const chartHeight = height - topPad - bottomPad;
  const stepX = chartWidth / (data.length - 1 || 1);
  const axisStyle = { stroke: 'var(--color-border)' };
  const gridStyle = { stroke: 'var(--color-bg-hover)', strokeDasharray: '4,4' };
  const labelStyle = { fill: 'var(--color-text-muted)', fontSize: 10 };
  const lineStyle = { fill: 'none', stroke: 'var(--color-accent)', strokeWidth: 2 };
  const pointStyle = { fill: 'var(--color-accent)' };
  const points = data.map((d, i) => {
    const x = leftPad + i * stepX;
    const y = topPad + chartHeight - ((d.y - minY) / (maxY - minY || 1)) * chartHeight;
    return `${x},${y}`;
  }).join(' ');
  return (
    <svg width={svgWidth} height={height} role="img" aria-label="Line chart">
      {[0, 0.25, 0.5, 0.75, 1].map(frac => (
        <line key={frac} x1={leftPad} y1={topPad + chartHeight * frac} x2={leftPad + chartWidth} y2={topPad + chartHeight * frac} style={gridStyle} />
      ))}
      <line x1={leftPad} y1={topPad} x2={leftPad} y2={topPad + chartHeight} style={axisStyle} />
      <line x1={leftPad} y1={topPad + chartHeight} x2={leftPad + chartWidth} y2={topPad + chartHeight} style={axisStyle} />
      {[0, 0.25, 0.5, 0.75, 1].map(frac => (
        <text key={frac} x={leftPad - 8} y={topPad + chartHeight * (1 - frac) + 4} textAnchor="end" style={labelStyle}>
          {Math.round(minY + (maxY - minY) * (1 - frac))}
        </text>
      ))}
      <polyline points={points} style={lineStyle} />
      {data.map((d, i) => {
        const x = leftPad + i * stepX;
        const y = topPad + chartHeight - ((d.y - minY) / (maxY - minY || 1)) * chartHeight;
        return (
          <g key={i}>
            <circle cx={x} cy={y} r={4} style={pointStyle} />
            <text x={x} y={topPad + chartHeight + 16} textAnchor="middle" style={labelStyle}>{d.x}</text>
          </g>
        );
      })}
    </svg>
  );
};

export default function DashboardPage() {
  const { message } = App.useApp();
  const { signOut } = useAuth();
  const [kpis, setKpis] = useState<DashboardKpis | null>(null);
  const [departments, setDepartments] = useState<DepartmentStatus[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [employeeStats, setEmployeeStats] = useState<EmployeeDashboardStats | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [kpis, depts, acts, emp] = await Promise.all([
        api.dashboardOverview(),
        api.dashboardDepartments(),
        api.dashboardActivities(),
        api.dashboardEmployees(),
      ]);
      setKpis(kpis);
      setDepartments(depts);
      setActivities(acts);
      setEmployeeStats(emp);
    } catch (e) {
      if (isSessionExpired(e)) return void signOut();
      message.error(e instanceof Error ? e.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [message, signOut]);

  useEffect(() => {
    void load();
  }, [load]);

  const deptColumns: TableProps<DepartmentStatus>['columns'] = [
    { title: 'Code', dataIndex: 'code', width: 100 },
    { title: 'Department', dataIndex: 'name' },
    { title: 'Open tasks', dataIndex: 'open_tasks', width: 110, align: 'right' },
    { title: 'Total tasks', dataIndex: 'total_tasks', width: 110, align: 'right' },
    {
      title: 'Status',
      dataIndex: 'status',
      width: 120,
      render: (s: DepartmentStatus['status']) =>
        s === 'attention' ? <Tag color="red">Attention</Tag> : <Tag color="green">Normal</Tag>,
    },
  ];

  return (
    <div>
      <Row justify="space-between" align="middle" style={{ marginBottom: 20 }}>
        <h2 style={{ margin: 0, color: 'var(--color-text-primary)' }}>Operations overview</h2>
        <Button onClick={() => void load()} icon={<ReloadOutlined />} size="small">
          Refresh
        </Button>
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={12} md={6} lg={3}>
          <Card loading={loading} styles={{ body: { textAlign: 'center' } }}>
            <Statistic title="Total orders" value={kpis?.orders ?? 0} />
          </Card>
        </Col>
        <Col xs={12} md={6} lg={3}>
          <Card loading={loading} styles={{ body: { textAlign: 'center' } }}>
            <Statistic title="Open orders" value={kpis?.orders_open ?? 0} />
          </Card>
        </Col>
        <Col xs={12} md={6} lg={3}>
          <Card loading={loading} styles={{ body: { textAlign: 'center' } }}>
            <Statistic title="Production" value={kpis?.production_pct ?? 0} suffix="%" precision={1} />
          </Card>
        </Col>
        <Col xs={12} md={6} lg={3}>
          <Card loading={loading} styles={{ body: { textAlign: 'center' } }}>
            <Statistic title="Inventory health" value={kpis?.inventory_pct ?? 0} suffix="%" precision={1} />
          </Card>
        </Col>
        <Col xs={12} md={6} lg={3}>
          <Card loading={loading} styles={{ body: { textAlign: 'center' } }}>
            <Statistic title="Delayed orders" value={kpis?.delayed_orders ?? 0} />
          </Card>
        </Col>
        <Col xs={12} md={6} lg={3}>
          <Card loading={loading} styles={{ body: { textAlign: 'center' } }}>
            <Statistic title="Material alerts" value={kpis?.material_alerts ?? 0} />
          </Card>
        </Col>
        <Col xs={12} md={6} lg={3}>
          <Card loading={loading} styles={{ body: { textAlign: 'center' } }}>
            <Statistic title="Open tasks" value={kpis?.pending_tasks ?? 0} />
          </Card>
        </Col>
        <Col xs={12} md={6} lg={3}>
          <Card loading={loading} styles={{ body: { textAlign: 'center' } }}>
            <Statistic
              title="On-time delivery"
              value={kpis && kpis.orders ? Math.round(((kpis.orders - (kpis.delayed_orders ?? 0)) / kpis.orders) * 100) : 0}
              suffix="%"
              precision={1}
            />
          </Card>
        </Col>
      </Row>

      <Card title="Department status" style={{ marginTop: 16 }}>
        <Table<DepartmentStatus>
          rowKey="code"
          columns={deptColumns}
          dataSource={departments}
          loading={loading}
          pagination={false}
          size="middle"
        />
      </Card>

      <Card title="Recent activity" style={{ marginTop: 16 }}>
        <Timeline
          items={activities.map((a) => ({
            children: (
              <>
                <strong>{a.actor}</strong> {a.action} {a.entity_type}
                {a.entity_ref ? ` · ${a.entity_ref}` : ''}
                <div style={{ color: 'var(--color-text-muted)', fontSize: 12 }}>
                  {new Date(a.at).toLocaleString()}
                </div>
              </>
            ),
          }))}
        />
      </Card>

      {employeeStats && (
        <Card title="Employee overview" style={{ marginTop: 16 }}>
          <Tabs
            defaultActiveKey="dept"
            items={[
              {
                key: 'dept',
                label: 'By Department',
                children: (
                  <div style={{ paddingTop: 16, textAlign: 'center' }}>
                    <BarChart
                      data={employeeStats.by_department.map(d => ({
                        label: d.dept_code,
                        value: d.count,
                      }))}
                      height={260}
                    />
                    <div style={{ marginTop: 12, fontSize: 12, color: 'var(--color-text-muted)' }}>
                      Total employees: {employeeStats.total}
                    </div>
                  </div>
                ),
              },
              {
                key: 'role',
                label: 'By Role',
                children: (
                  <div style={{ paddingTop: 16, display: 'flex', justifyContent: 'center', gap: 32, flexWrap: 'wrap' }}>
                    <div style={{ textAlign: 'center' }}>
                      <PieChart
                        data={employeeStats.by_role.map((r) => ({
                          label: r.role_code,
                          value: r.count,
                          color: 'var(--color-accent)',
                        }))}
                        size={260}
                      />
                    </div>
                    <div style={{ maxWidth: 280 }}>
                      {employeeStats.by_role.map(r => (
                        <div key={r.role_code} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                          <span style={{ color: 'var(--color-text-primary)' }}>{r.role_name} ({r.role_code})</span>
                          <strong>{r.count}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                ),
              },
              {
                key: 'trend',
                label: 'Headcount Trend (6m)',
                children: (
                  <div style={{ paddingTop: 16, textAlign: 'center' }}>
                    {employeeStats.trend.length > 0 ? (
                      <>
                        <LineChart
                          data={employeeStats.trend.map(t => ({ x: t.month, y: t.headcount }))}
                          height={260}
                          width={600}
                        />
                        <div style={{ marginTop: 12, fontSize: 12, color: 'var(--color-text-muted)' }}>
                          Headcount over the last 6 months
                        </div>
                      </>
                    ) : (
                      <div style={{ color: 'var(--color-text-muted)', fontSize: 12 }}>No trend data available.</div>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </Card>
      )}

      {kpis && (
        <Card title="Order status" style={{ marginTop: 16 }}>
          <Row gutter={[16, 16]}>
            <Col xs={24} md={12}>
              <div style={{ textAlign: 'center', paddingTop: 8 }}>
                <PieChart
                  size={260}
                  data={[
                    { label: 'Open', value: kpis.orders_open ?? 0, color: 'var(--color-accent)' },
                    { label: 'Delayed', value: kpis.delayed_orders ?? 0, color: 'var(--color-danger)' },
                    { label: 'Closed', value: Math.max((kpis.orders ?? 0) - (kpis.orders_open ?? 0) - (kpis.delayed_orders ?? 0), 0), color: 'var(--color-success)' },
                  ]}
                />
                <div style={{ marginTop: 12, fontSize: 12, color: 'var(--color-text-muted)' }}>
                  Total orders: {kpis.orders}
                </div>
              </div>
            </Col>
          </Row>
        </Card>
      )}
    </div>
  );
}
