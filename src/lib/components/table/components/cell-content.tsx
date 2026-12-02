import { CheckOutlined, FormOutlined, UndoOutlined } from '@ant-design/icons';
import { Button, Input, InputNumber, Tooltip } from 'antd';
import _ from 'lodash';
import React, { useContext } from 'react';
import styled from 'styled-components';
import { useIntl } from '../../../../lib/hooks/useIntl';
import AutoTooltip from '../../auto-tooltip';
import RowContext from '../row-context';
import { type CellContentProps } from '../types';

const CellContentWrapper = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  max-width: 100%;
  display: flex;
  align-items: center;
  justify-content: inherit;
`;

interface EditButtonsProps {
  isEditing: boolean;
  editable?: any;
  handleSubmit: () => void;
  handleUndo: () => void;
  handleEdit: () => void;
}

interface ContentProps {
  isEditing: boolean;
  current: any;
  editable: any;
  onChange: (val: any) => void;
  row?: any;
  render?: (text: any, record: any) => React.ReactNode;
}

const EditButtons: React.FC<EditButtonsProps> = (props) => {
  const intl = useIntl();
  const { isEditing, editable, handleSubmit, handleUndo, handleEdit } = props;
  if (!editable) {
    return null;
  }

  if (isEditing) {
    return (
      <span className="flex-column">
        <Tooltip
          key="confirm"
          title={intl.formatMessage({ id: 'common.button.confirm' })}
        >
          <Button
            type="text"
            size="small"
            className="m-l-10"
            onClick={handleSubmit}
            aria-label={intl.formatMessage({ id: 'common.button.confirm' })}
          >
            <CheckOutlined />
          </Button>
        </Tooltip>
        <Tooltip
          title={intl.formatMessage({ id: 'common.button.cancel' })}
          key="undo"
        >
          <Button
            type="text"
            size="small"
            className="m-l-10"
            onClick={handleUndo}
            aria-label={intl.formatMessage({ id: 'common.button.undo' })}
          >
            <UndoOutlined />
          </Button>
        </Tooltip>
      </span>
    );
  }
  return (
    <span className="flex-column">
      <Tooltip
        key="edit"
        title={
          _.isBoolean(editable) ? (
            intl.formatMessage({ id: 'common.button.edit' })
          ) : (
            <span>{editable.title || ''}</span>
          )
        }
      >
        <Button
          type="text"
          size="small"
          className="m-l-10"
          onClick={handleEdit}
          aria-label={intl.formatMessage({ id: 'common.button.edit' })}
        >
          {editable?.icon || <FormOutlined />}
        </Button>
      </Tooltip>
    </span>
  );
};

const Content: React.FC<ContentProps> = (props) => {
  const { editable, current, isEditing, row, render, onChange } = props;
  if (isEditing && editable) {
    const isNumType =
      typeof editable === 'object' && editable?.valueType === 'number';
    return isNumType ? (
      <InputNumber
        style={{ width: '80px' }}
        min={0}
        value={current}
        onChange={onChange}
      />
    ) : (
      <Input value={current} onChange={(e) => onChange(e.target.value)} />
    );
  }

  if (render) {
    return render(current, row);
  }
  if (typeof current === 'string' || typeof current === 'number') {
    return (
      <AutoTooltip ghost minWidth={20}>
        <span>{current}</span>
      </AutoTooltip>
    );
  }
  return current;
};

const CellContent: React.FC<CellContentProps> = (props) => {
  const { row, onCell } = useContext(RowContext);
  const { dataIndex, render, editable } = props;
  const [isEditing, setIsEditing] = React.useState(false);
  const [editingValue, setEditingValue] = React.useState(null);

  const displayValue = isEditing ? editingValue : row[dataIndex];

  const handleEdit = () => {
    setEditingValue(row[dataIndex]);
    setIsEditing(true);
  };

  const handleSubmit = async () => {
    await onCell?.(
      {
        ...row,
        [dataIndex]: editingValue
      },
      {
        dataIndex,
        newValue: editingValue,
        oldValue: row[dataIndex]
      }
    );
    setIsEditing(false);
  };

  const handleUndo = () => {
    setIsEditing(false);
  };

  const handleValueChange = (val: any) => {
    setEditingValue(val);
  };

  return (
    <CellContentWrapper>
      <Content
        onChange={handleValueChange}
        isEditing={isEditing}
        editable={editable}
        current={displayValue}
        row={row}
        render={render}
      ></Content>
      <EditButtons
        editable={editable}
        isEditing={isEditing}
        handleEdit={handleEdit}
        handleSubmit={handleSubmit}
        handleUndo={handleUndo}
      ></EditButtons>
    </CellContentWrapper>
  );
};

export default CellContent;
