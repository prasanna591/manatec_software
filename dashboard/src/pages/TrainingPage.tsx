import { useCallback, useEffect, useState } from 'react';
import {
  App,
  Button,
  Card,
  Col,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tag,
} from 'antd';
import type { TableProps } from 'antd';
import { UserOutlined } from '@ant-design/icons';

import { api } from '../api/client';
import { isSessionExpired, useAuth } from '../auth/AuthContext';
import type {
  FeedbackQuestion,
  TrainingFeedbackForm,
  TrainingFeedbackResponse,
  TrainingSession,
} from '../api/types';

const STATUS_COLOR: Record<string, string> = {
  scheduled: '#1890ff',
  completed: '#52c41a',
  cancelled: '#f5222d',
};

export default function TrainingPage() {
  const { message } = App.useApp();
  const { signOut } = useAuth();
  const [sessions, setSessions] = useState<TrainingSession[]>([]);
  const [forms, setForms] = useState<TrainingFeedbackForm[]>([]);
  const [responses, setResponses] = useState<TrainingFeedbackResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [sessionOpen, setSessionOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [responsesOpen, setResponsesOpen] = useState(false);
  const [selectedSession, setSelectedSession] = useState<TrainingSession | null>(null);
  const [sessionForm] = Form.useForm();
  const [formForm] = Form.useForm();

  const load = useCallback(async () => {
    try {
      const [s, f, r] = await Promise.all([
        api.trainingSessions(),
        api.trainingFeedbackForms(),
        api.trainingFeedbackResponses(),
      ]);
      setSessions(Array.isArray(s) ? s : []);
      setForms(Array.isArray(f) ? f : []);
      setResponses(Array.isArray(r) ? r : []);
    } catch (e) {
      if (isSessionExpired(e)) return void signOut();
      message.error(e instanceof Error ? e.message : 'Failed to load training data');
    } finally {
      setLoading(false);
    }
  }, [message, signOut]);

  useEffect(() => {
    void load();
  }, [load]);

  const statusTag = (status: string) => (
    <Tag color={STATUS_COLOR[status] || '#666'}>
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </Tag>
  );

  const columns: TableProps<TrainingSession>['columns'] = [
    {
      title: 'Title',
      dataIndex: 'title',
      width: 200,
    },
    {
      title: 'Topic',
      dataIndex: 'topic',
      width: 150,
    },
    {
      title: 'Trainer',
      dataIndex: 'trainer_name',
      width: 120,
    },
    {
      title: 'Date',
      dataIndex: 'scheduled_at',
      width: 140,
      render: (text: string) => new Date(text).toLocaleDateString(),
    },
    {
      title: 'Attendees',
      dataIndex: 'attendee_codes',
      width: 100,
      render: (codes: string[]) => (codes ?? []).length,
    },
    {
      title: 'Status',
      dataIndex: 'status',
      width: 100,
      render: (text: string) => statusTag(text),
    },
    {
      title: 'Actions',
      dataIndex: 'id',
      width: 160,
      render: (_id: number, record: TrainingSession) => (
        <Space>
          <Button
            size="small"
            onClick={() => {
              setSelectedSession(record);
              setResponsesOpen(true);
            }}
          >
            View Feedback
          </Button>
          <Button
            size="small"
            onClick={() => {
              formForm.setFieldsValue({ session_id: record.id });
              setFormOpen(true);
            }}
          >
            Feedback Form
          </Button>
          <Button
            size="small"
            onClick={() => {
              sessionForm.setFieldsValue({
                id: record.id,
                title: record.title,
                topic: record.topic,
                trainer_name: record.trainer_name,
                scheduled_at: record.scheduled_at,
                duration_minutes: record.duration_minutes,
                location: record.location,
                attendee_codes: record.attendee_codes.join(','),
                notes: record.notes,
              });
              setSessionOpen(true);
            }}
          >
            Edit
          </Button>
        </Space>
      ),
    },
  ];

  const responseColumns: TableProps<TrainingFeedbackResponse>['columns'] = [
    {
      title: 'Employee',
      dataIndex: 'employee_id',
      width: 120,
    },
    {
      title: 'Submitted',
      dataIndex: 'submitted_at',
      width: 140,
      render: (text: string) => new Date(text).toLocaleString(),
    },
    {
      title: 'Answers',
      dataIndex: 'answers',
      width: 300,
      render: (answers: Record<string, string | number | boolean>) =>
        Object.entries(answers ?? {}).map(([k, v]) => (
          <span key={k} style={{ display: 'block', fontSize: 12 }}>
            {k}: {v}
          </span>
        )),
    },
  ];

  const createSession = () => {
    sessionForm.resetFields();
    setSelectedSession(null);
    setSessionOpen(true);
  };

  const handleSessionSubmit = async () => {
    try {
      const values = await sessionForm.validateFields();
      const attendeeCodes = values.attendee_codes
        .split(',')
        .map((c: string) => c.trim())
        .filter(Boolean);
      if (values.id) {
        // Update existing session
        await api.setTrainingSessionStatus(values.id, values.status);
      } else {
        await api.createTrainingSession({
          title: values.title,
          topic: values.topic,
          trainer_name: values.trainer_name,
          scheduled_at: values.scheduled_at,
          duration_minutes: values.duration_minutes,
          location: values.location,
          attendee_codes: attendeeCodes,
          notes: values.notes,
        });
      }
      setSessionOpen(false);
      void load();
      message.success('Training session saved');
    } catch (e) {
      if (isSessionExpired(e)) return void signOut();
      message.error(e instanceof Error ? e.message : 'Failed to save session');
    }
  };

  const handleFormSubmit = async () => {
    try {
      const values = await formForm.validateFields();
      const questions: FeedbackQuestion[] = (values.questions ?? []).map((q: any, i: number) => ({
        id: q.id || `q${i + 1}`,
        question: q.question,
        type: q.type,
        required: q.required ?? true,
        options: q.options ?? [],
      }));
      await api.createTrainingFeedbackForm({
        session_id: values.session_id,
        title: values.title,
        instructions: values.instructions,
        questions,
        is_published: values.is_published,
      });
      setFormOpen(false);
      void load();
      message.success('Feedback form saved');
    } catch (e) {
      if (isSessionExpired(e)) return void signOut();
      message.error(e instanceof Error ? e.message : 'Failed to save feedback form');
    }
  };

  const handlePublish = async (form: TrainingFeedbackForm) => {
    try {
      await api.publishTrainingFeedbackForm(form.id, !form.is_published);
      void load();
      message.success(
        `Feedback form ${!form.is_published ? 'published' : 'unpublished'} successfully`,
      );
    } catch (e) {
      if (isSessionExpired(e)) return void signOut();
      message.error(e instanceof Error ? e.message : 'Failed to update form');
    }
  };

  const { user } = useAuth();
  const can = (module: string, action: string) =>
    (user?.permissions ?? []).includes(`${module}:${action}`);
  const canCreate = can('Training', 'create');
  const canView = can('Training', 'view');

  if (!canView) {
    return (
      <div style={{ padding: 24 }}>
        <p>You do not have permission to view training sessions.</p>
      </div>
    );
  }

  return (
    <div style={{ padding: 24 }}>
      <Row gutter={16}>
        <Col span={16}>
          <h2 style={{ margin: 0 }}>Training Sessions</h2>
        </Col>
        <Col span={8} style={{ textAlign: 'right' }}>
          {canCreate && (
            <Button type="primary" icon={<UserOutlined />} onClick={createSession}>
              New Training Session
            </Button>
          )}
        </Col>
      </Row>

      {loading ? (
        <Card>Loading training sessions…</Card>
      ) : (
        <div>
          <Card>
            <Table<TrainingSession>
              dataSource={sessions}
              columns={columns}
              rowKey="id"
              pagination={{ pageSize: 20 }}
            />
          </Card>

          <Row gutter={16} style={{ marginTop: 24 }}>
            <Col span={12}>
              <Card title="Feedback Forms">
                {forms.length === 0 ? (
                  <p>No feedback forms created yet.</p>
                ) : (
                  <Table<TrainingFeedbackForm>
                    dataSource={forms}
                    columns={[
                      {
                        title: 'Title',
                        dataIndex: 'title',
                      },
                      {
                        title: 'Session',
                        dataIndex: 'session_id',
                        render: (sid: number) => {
                          const s = sessions.find((x) => x.id === sid);
                          return s ? s.title : `Session #${sid}`;
                        },
                      },
                      {
                        title: 'Published',
                        dataIndex: 'is_published',
                        render: (pub: boolean) =>
                          pub ? <Tag color="green">Yes</Tag> : <Tag color="grey">No</Tag>,
                      },
                      {
                        title: 'Actions',
                        dataIndex: 'id',
                        render: (_: number, record: TrainingFeedbackForm) => (
                          <Space>
                            <Button
                              size="small"
                              onClick={() => void handlePublish(record)}
                            >
                              {record.is_published ? 'Unpublish' : 'Publish'}
                            </Button>
                            <Button
                              size="small"
                              onClick={() => {
                                setSelectedSession(
                                  sessions.find((s) => s.id === record.session_id) ??
                                    null,
                                );
                                setResponsesOpen(true);
                              }}
                            >
                              Responses
                            </Button>
                          </Space>
                        ),
                      },
                    ]}
                    pagination={{ pageSize: 20 }}
                  />
                )}
              </Card>
            </Col>
            <Col span={12}>
              <Card title="Feedback Responses">
                {responses.length === 0 ? (
                  <p>No feedback responses yet.</p>
                ) : (
                  <Table<TrainingFeedbackResponse>
                    dataSource={responses}
                    columns={responseColumns}
                    pagination={{ pageSize: 20 }}
                  />
                )}
              </Card>
            </Col>
          </Row>
        </div>
        )}

      {/* Create/Edit Session Modal */}
      <Modal
        title={selectedSession ? 'Edit Training Session' : 'New Training Session'}
        open={sessionOpen}
        onOk={handleSessionSubmit}
        onCancel={() => setSessionOpen(false)}
        width={600}
      >
        <Form layout="vertical" form={sessionForm}>
          <Form.Item label="Title" name="title" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="Topic" name="topic">
            <Input />
          </Form.Item>
          <Form.Item label="Trainer" name="trainer_name">
            <Input />
          </Form.Item>
          <Form.Item
            label="Date & Time"
            name="scheduled_at"
            rules={[{ required: true }]}
          >
            <Input placeholder="YYYY-MM-DDTHH:mm" />
          </Form.Item>
          <Form.Item label="Duration (min)" name="duration_minutes" initialValue={60}>
            <InputNumber />
          </Form.Item>
          <Form.Item label="Location" name="location">
            <Input />
          </Form.Item>
          <Form.Item
            label="Attendee Codes (comma-separated)"
            name="attendee_codes"
            rules={[{ required: true }]}
          >
            <Input placeholder="EMP001, EMP002" />
          </Form.Item>
          <Form.Item label="Notes" name="notes">
            <Input.TextArea />
          </Form.Item>
          {selectedSession && (
            <Form.Item label="Status" name="status">
              <Select
                options={['scheduled', 'completed', 'cancelled'].map((s) => ({
                  label: s,
                  value: s,
                }))}
              />
            </Form.Item>
          )}
        </Form>
      </Modal>

      {/* Create Feedback Form Modal */}
      <Modal
        title="Create Feedback Form"
        open={formOpen}
        onOk={handleFormSubmit}
        onCancel={() => setFormOpen(false)}
        width={700}
      >
        <Form layout="vertical" form={formForm}>
          <Form.Item label="Session" name="session_id" rules={[{ required: true }]}>
            <Select
              options={sessions.map((s) => ({ label: s.title, value: s.id }))}
            />
          </Form.Item>
          <Form.Item label="Form Title" name="title" initialValue="Training Feedback">
            <Input />
          </Form.Item>
          <Form.Item label="Instructions" name="instructions">
            <Input.TextArea />
          </Form.Item>
          <Form.Item label="Publish to attendees?" name="is_published" valuePropName="checked">
            <Button type="text">Publish</Button>
          </Form.Item>
          <Form.Item label="Questions" name="questions">
            <div style={{ maxHeight: 300, overflowY: 'auto', border: '1px solid #d9d9d9', padding: 12 }}>
              {[1, 2, 3].map((i) => (
                <Card key={i} style={{ marginBottom: 12, padding: 12 }}>
                  <Form.Item label={`Question ${i} - ID`} name={[`questions`, i, 'id']}>
                    <Input placeholder="q1" />
                  </Form.Item>
                  <Form.Item label={`Question ${i} - Text`} name={[`questions`, i, 'question']}>
                    <Input placeholder="How was the training?" />
                  </Form.Item>
                  <Form.Item
                    label={`Question ${i} - Type`}
                    name={[`questions`, i, 'type']}
                  >
                    <Select
                      options={['rating', 'text', 'choice', 'boolean'].map((t) => ({
                        label: t,
                        value: t,
                      }))}
                    />
                  </Form.Item>
                  <Form.Item
                    label={`Question ${i} - Required`}
                    name={[`questions`, i, 'required']}
                    valuePropName="checked"
                  >
                    <Button type="text">Required</Button>
                  </Form.Item>
                  <Form.Item label={`Question ${i} - Options`} name={[`questions`, i, 'options']}>
                    <Input placeholder="Comma-separated for choice type" />
                  </Form.Item>
                </Card>
              ))}
            </div>
          </Form.Item>
        </Form>
      </Modal>

      {/* Responses Modal */}
      <Modal
        title="Feedback Responses"
        open={responsesOpen}
        onCancel={() => setResponsesOpen(false)}
        width={800}
      >
        <Table<TrainingFeedbackResponse>
          dataSource={responses}
          columns={responseColumns}
          pagination={{ pageSize: 20 }}
          rowKey="id"
        />
      </Modal>
    </div>
  );
}
