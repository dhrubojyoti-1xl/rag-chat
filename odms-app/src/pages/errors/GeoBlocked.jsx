import { Result, Button } from 'antd';
import { GlobalOutlined } from '@ant-design/icons';
import { useNavigate, useSearchParams } from 'react-router-dom';

// Shown when the IP Blocker rejects access: this account/plan is restricted to
// the country where it was purchased and is being used from somewhere else.
const GeoBlocked = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const reason = params.get('reason')
    ? decodeURIComponent(params.get('reason'))
    : 'This account can only be used from the country where the plan was purchased.';

  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
      <Result
        icon={<GlobalOutlined style={{ color: '#ff4d4f' }} />}
        title="Access restricted in your region"
        subTitle={reason}
        extra={
          <Button type="primary" onClick={() => navigate('/login')}>
            Back to Login
          </Button>
        }
      />
    </div>
  );
};

export default GeoBlocked;
