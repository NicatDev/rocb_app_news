import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Form, Input } from 'antd';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { registerUser, resendRegistration, verifyRegistration } from '../../../api/account';
import AuthLayout from '../AuthLayout';
import { authFeedback } from '../authFeedback';
import styles from '../auth.module.scss';

const storageKey = 'rtc-registration';
const required = [{ required: true }];

function savedChallenge() {
    try {
        const saved = JSON.parse(sessionStorage.getItem(storageKey));
        return saved?.challenge && saved.startedAt > Date.now() - 86400000 ? saved : null;
    } catch {
        return null;
    }
}

function storeChallenge(value) {
    try {
        if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
        else sessionStorage.removeItem(storageKey);
    } catch {
        // The flow still works in memory when browser storage is unavailable.
    }
}

function timeLeft(deadline, now) {
    return Math.max(0, Math.ceil((deadline - now) / 1000));
}

export default function Register() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [detailsForm] = Form.useForm();
    const [codeForm] = Form.useForm();
    const [challenge, setChallenge] = useState(savedChallenge);
    const [now, setNow] = useState(Date.now);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [busy, setBusy] = useState('');
    const [locked, setLocked] = useState(false);
    const pending = useRef(false);

    useEffect(() => {
        if (!challenge) return;
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [challenge]);

    function updateChallenge(value) {
        setChallenge(value);
        storeChallenge(value);
    }

    function signIn(email) {
        updateChallenge(null);
        navigate('/login', { replace: true, state: { notice: 'auth_verified', identifier: email } });
    }

    async function run(action, values = {}) {
        if (pending.current) return;
        pending.current = true;
        setBusy(action);
        setError('');
        setNotice('');
        try {
            let response;
            if (action === 'start') {
                const { confirm_password: _confirmation, ...data } = values;
                response = await registerUser(data);
                detailsForm.setFieldsValue({ password: '', confirm_password: '' });
            } else if (action === 'verify') {
                response = await verifyRegistration({ challenge: challenge.challenge, code: values.code });
            } else {
                response = await resendRegistration({ challenge: challenge.challenge });
            }
            const data = response.data;
            if (data.verified) {
                signIn(challenge.email);
                return;
            }
            const time = Date.now();
            setNow(time);
            updateChallenge({
                challenge: data.challenge,
                email: data.email,
                startedAt: challenge?.startedAt || time,
                expiresAt: time + data.expires_in * 1000,
                resendAt: time + data.retry_after * 1000,
            });
            setLocked(false);
            if (action === 'resend') {
                codeForm.resetFields();
                setNotice(t('auth_code_resent'));
            }
        } catch (err) {
            const data = err.response?.data;
            if (data?.code === 'too_many_codes' || data?.code === 'challenge_expired') setLocked(true);
            if (challenge && Number(data?.retry_after) > 0) {
                updateChallenge({ ...challenge, resendAt: Date.now() + data.retry_after * 1000 });
            }
            setError(authFeedback(err, t, action === 'start' ? detailsForm : codeForm));
        } finally {
            pending.current = false;
            setBusy('');
        }
    }

    function editDetails() {
        updateChallenge(null);
        setLocked(false);
        setNotice('');
        setError('');
    }

    const resendIn = challenge ? timeLeft(challenge.resendAt, now) : 0;
    const expiresIn = challenge ? timeLeft(challenge.expiresAt, now) : 0;
    const shownCodeTime = `${Math.floor(expiresIn / 60)}:${String(expiresIn % 60).padStart(2, '0')}`;

    return (
        <AuthLayout wide={!challenge} title={t(challenge ? 'auth_verify' : 'auth_create')}
            description={challenge ? t('auth_code_sent', { email: challenge.email }) : t('auth_register_intro')}
            footer={<Link to="/login">{t('already_have_account')}</Link>}>
            {(error || notice) && <Alert className={styles.notice} showIcon type={error ? 'error' : 'success'} title={error || notice} />}
            {challenge ? (
                <>
                    <Form form={codeForm} layout="vertical" size="large" requiredMark={false}
                        onFinish={values => run('verify', values)}>
                        <Form.Item name="code" label={t('auth_code')} normalize={value => value.replace(/[^0-9]/g, '').slice(0, 6)}
                            rules={[{ required: true, pattern: /^[0-9]{6}$/, message: t('auth_six_digits') }]}>
                            <Input className={styles.code} inputMode="numeric" autoComplete="one-time-code" autoFocus />
                        </Form.Item>
                        <p className={styles.hint}>{expiresIn ? t('auth_code_expires', { time: shownCodeTime }) : t('auth_code_expired')}</p>
                        <Button className={styles.action} type="primary" htmlType="submit" loading={busy === 'verify'}
                            disabled={locked || !expiresIn || !!busy && busy !== 'verify'} block>{t('auth_verify')}</Button>
                    </Form>
                    <p className={styles.hint}>{t('auth_spam')}</p>
                    <Button type="link" disabled={!!busy || resendIn > 0} onClick={() => run('resend')}>
                        {resendIn ? t('auth_resend_after', { seconds: resendIn }) : t('auth_resend')}
                    </Button>
                    <Button type="link" disabled={!!busy} onClick={editDetails}>{t('auth_edit_details')}</Button>
                </>
            ) : (
                <Form form={detailsForm} layout="vertical" size="large" requiredMark={false}
                    initialValues={{ email: challenge?.email }} onFinish={values => run('start', values)}>
                    <div className={styles.fields}>
                        <Form.Item name="first_name" label={t('first_name')} rules={required}><Input autoComplete="given-name" maxLength={150} /></Form.Item>
                        <Form.Item name="last_name" label={t('last_name')} rules={required}><Input autoComplete="family-name" maxLength={150} /></Form.Item>
                        <Form.Item name="username" label={t('username')} rules={required}><Input autoComplete="username" autoCapitalize="none" maxLength={150} /></Form.Item>
                        <Form.Item name="email" label={t('email')} rules={[{ required: true, type: 'email' }]}><Input type="email" autoComplete="email" maxLength={254} /></Form.Item>
                        <Form.Item name="company" label={t('company')}><Input autoComplete="organization" maxLength={255} /></Form.Item>
                        <Form.Item name="phone_number" label={t('phone_number')}><Input type="tel" autoComplete="tel" maxLength={20} /></Form.Item>
                        <Form.Item name="field" label={t('field_placeholder')}><Input maxLength={255} /></Form.Item>
                        <Form.Item name="password" label={t('password')} rules={[{ required: true, min: 8 }]}>
                            <Input.Password autoComplete="new-password" maxLength={128} />
                        </Form.Item>
                        <Form.Item name="confirm_password" label={t('confirm_password')} dependencies={['password']}
                            rules={[{ required: true }, ({ getFieldValue }) => ({
                                validator: (_, value) => !value || getFieldValue('password') === value
                                    ? Promise.resolve() : Promise.reject(new Error(t('passwords_do_not_match'))),
                            })]}>
                            <Input.Password autoComplete="new-password" maxLength={128} />
                        </Form.Item>
                    </div>
                    <Button className={styles.action} type="primary" htmlType="submit" block loading={busy === 'start'}>{t('auth_send_code')}</Button>
                </Form>
            )}
        </AuthLayout>
    );
}
