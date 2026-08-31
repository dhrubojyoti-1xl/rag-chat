import { Spin } from 'antd';

const LoadingSpinner = ({ tip = 'Loading...', fullScreen = false }) => {
  if (fullScreen) {
    return (
      <div style={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        height: '100vh',
        width: '100%',
      }}>
        <Spin size="large" tip={tip} />
      </div>
    );
  }

  return (
    <div style={{
      display: 'flex',
      justifyContent: 'center',
      alignItems: 'center',
      padding: '50px 0',
    }}>
      <Spin size="large" tip={tip} />
    </div>
  );
};

export default LoadingSpinner;
