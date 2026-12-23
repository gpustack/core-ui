import styled from 'styled-components';

const Wrapper = styled.div`
  border-radius: var(--border-radius-lg);
  background-color: var(--ant-color-bg-container);
  box-shadow: none;
  padding: 8px 16px;
  border: 1px solid var(--ant-color-border);
`;

const CardWrapper = (props: any) => {
  const { children, style, className, ...rest } = props;
  return (
    <Wrapper {...rest} className={className} style={{ ...style }}>
      {children}
    </Wrapper>
  );
};

export default CardWrapper;
